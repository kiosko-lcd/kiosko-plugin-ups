// The times on the tiles are local: the tests run on Madrid's clock, whatever the machine's.
process.env.TZ = 'Europe/Madrid';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderWidget, widgetState } from '@kiosko/sdk/testing';
import { demoOnBattery, demoState } from './demo.ts';
import { percent } from './draw.ts';
import { power } from './power.ts';
import { STATE, type UpsData } from './source.ts';
import { status } from './ups-status.ts';

const now = Date.UTC(2026, 11, 9, 18, 47);
const states: Record<string, UpsData> = {
  mains: demoState(now),
  battery: demoOnBattery(now),
  low: { ...demoOnBattery(now), lowBattery: true, charge: 9, runtimeS: 95 },
  lost: { ...demoState(now), lost: true, online: false },
  replace: { ...demoState(now), replaceBattery: true, charging: true, charge: 71, runtimeS: 1490 },
  overload: { ...demoState(now), overload: true, load: 100, watts: 660, overloadSince: now - 60_000 },
  bare: { ...demoState(now), history: [], outages: [], watts: undefined, inputV: undefined, runtimeS: undefined },
};
const sizes = [
  { w: 160, h: 90 },
  { w: 320, h: 240 },
  { w: 200, h: 400 },
  { w: 480, h: 300 },
  { w: 800, h: 480 },
  { w: 1920, h: 462 },
  { w: 1920, h: 120 },
  { w: 600, h: 800 },
];
const draw = (w: typeof status | typeof power, s: UpsData, o: Parameters<typeof renderWidget>[1] = {}) => renderWidget(w, { now, sources: { [STATE]: s }, ...o });

test('both widgets stay in their box, in every state, size and theme, ink included', () => {
  const spills: string[] = [];
  for (const w of [status, power])
    for (const [k, s] of Object.entries(states))
      for (const size of sizes)
        for (const theme of ['midnight', 'paper', 'ink']) {
          const r = draw(w, s, { size, theme, locale: size.w === 160 ? 'zh-Hant' : 'de' });
          if (r.error || r.outside > 0) spills.push(`${w.id} ${k} ${size.w}×${size.h} ${theme}: ${r.error ?? `${r.outside} px out`}`);
        }
  assert.deepEqual(spills, []);
});

test('the status on mains: the charge with its battery, how long it would last, the load', () => {
  const r = draw(status, states.mains!);
  assert.deepEqual(r.texts, ['On mains', 'Eaton 5E 1100i', '100%', 'load 23%', '41 min of battery']);
  const es = draw(status, states.mains!, { locale: 'es' });
  assert.ok(es.texts.includes('Con red'));
  assert.ok(es.texts.includes(`carga ${percent(23, 'es')}`), es.texts.join(' | '));
});

test('the status on battery: the time left, big, since when; red when low', () => {
  const r = draw(status, states.battery!, { locale: 'es' });
  assert.deepEqual(r.texts, ['Con batería', 'Eaton 5E 1100i', '14 min', `carga ${percent(31, 'es')}`, `${percent(64, 'es')} · desde las 19:41`]);
  const low = draw(status, states.low!);
  assert.equal(low.texts[0], 'Battery low');
  assert.equal(low.texts[2], '1 min');
});

test('the status says no contact, a battery to replace, an overload; its own name when given', () => {
  assert.deepEqual(draw(status, states.lost!).texts, ['No contact', 'Eaton 5E 1100i', '—', 'The server has lost the UPS']);
  const rb = draw(status, states.replace!);
  assert.equal(rb.texts[0], 'Charging');
  assert.ok(rb.texts.includes('Replace the battery'));
  assert.ok(draw(status, states.overload!).texts.includes('Overload'));
  assert.equal(draw(status, states.mains!, { options: { label: 'Rack' } }).texts[1], 'Rack');
});

test('the load: watts big, the share on top, the mains voltage and the last cut', () => {
  assert.deepEqual(draw(power, states.mains!).texts, ['23%', 'Load', '152 W', 'Last cut Dec 7, 4 min', 'Input 231 V']);
  // On battery: since when, not the input.
  assert.deepEqual(draw(power, states.battery!).texts, ['31%', 'Load', '205 W', 'On battery since 7:41 PM']);
  // A cut earlier today: at what time, not the date.
  const today = draw(power, { ...states.mains!, outages: [{ from: now - 3 * 3_600_000, to: now - 3 * 3_600_000 + 5 * 60_000 }] });
  assert.ok(today.texts.some((t) => /^Last cut \d{1,2}:\d{2}( [AP]M)?, 5 min$/.test(t)), today.texts.join(' | '));
  // No contact: said on top, no figures.
  assert.deepEqual(draw(power, states.lost!).texts, ['No contact', 'Load', '—', 'Last cut Dec 7, 4 min']);
  // No watts: the load is the big figure; no cut seen.
  assert.deepEqual(draw(power, states.bare!).texts, ['Load', '23%', 'No power cuts seen']);
});

test('quiet when all is well; urgent off mains; shown only when troubled if asked', () => {
  assert.equal(widgetState(status, 'idle', { now, sources: { [STATE]: states.mains } }), true);
  assert.equal(widgetState(status, 'idle', { now, sources: { [STATE]: states.replace } }), false);
  assert.equal(widgetState(status, 'urgent', { now, sources: { [STATE]: states.battery } }), true);
  assert.equal(widgetState(status, 'urgent', { now, sources: { [STATE]: states.lost } }), false);
  assert.equal(widgetState(status, 'urgent', { now, sources: { [STATE]: states.mains } }), false);
  assert.equal(widgetState(status, 'visible', { now, sources: { [STATE]: states.mains }, options: { onlyWhenTroubled: true } }), false);
  assert.equal(widgetState(status, 'visible', { now, sources: { [STATE]: states.battery }, options: { onlyWhenTroubled: true } }), true);
  assert.equal(widgetState(status, 'visible', { now, sources: { [STATE]: states.mains } }), true);
  assert.equal(widgetState(power, 'idle', { now, sources: { [STATE]: states.mains } }), true);
  assert.equal(widgetState(power, 'idle', { now, sources: { [STATE]: states.overload } }), false);
});

test('repainted every minute only on battery, when the time left changes', () => {
  const redraw = status.redraw as (c: { sources: Record<string, unknown> }) => string;
  assert.equal(redraw({ sources: { [STATE]: states.battery } }), 'minute');
  assert.equal(redraw({ sources: { [STATE]: states.mains } }), 'never');
  // The load widget: once a minute while it draws the hour (it moves on), otherwise only when the figures change.
  const powerRedraw = power.redraw as (c: { options: Record<string, unknown> }) => string;
  assert.equal(powerRedraw({ options: { showHistory: true } }), 'minute');
  assert.equal(powerRedraw({ options: { showHistory: false } }), 'never');
});
