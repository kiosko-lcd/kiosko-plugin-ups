import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sourceAlerts } from '@kiosko/sdk/testing';
import { demoOnBattery, demoState } from './demo.ts';
import { NutError } from './nut.ts';
import { addressOf, BACK_MS, forget, readUps, sourceOptions, stateSource, upsKey, type SourceOptions, type UpsData } from './source.ts';
import { fakeNis, fakeUpsd, text } from './test-servers.ts';

const t0 = Date.UTC(2026, 11, 9, 18, 0);
const MIN = 60_000;
const opts = (o: Partial<SourceOptions>): SourceOptions => ({ ...sourceOptions.default, ...o });
/** The default options' UPS, as the alerts' ids name it. */
const AT = '@localhost-3493';
const en = (v: unknown) => (v as Record<string, string> | undefined)?.en;
const es = (v: unknown) => (v as Record<string, string> | undefined)?.es;

/** A fake upsd whose UPS `dummy` says what `now.vars` names, changed between reads. */
async function switchable(first: string) {
  const now = { vars: first };
  const upsd = await fakeUpsd((line) => {
    if (line === 'LIST UPS') return text('nut-list-ups.txt');
    if (line === 'LIST VAR dummy') return text(now.vars);
    if (line.startsWith('LIST VAR ')) return text('nut-unknown-ups.txt');
    return undefined;
  });
  return { upsd, now };
}

test('the address: the usual port per protocol, localhost when empty', () => {
  assert.deepEqual(addressOf({ protocol: 'nut', host: '', port: 0 }), { host: 'localhost', port: 3493 });
  assert.deepEqual(addressOf({ protocol: 'apcupsd', host: ' nas.local ', port: 0 }), { host: 'nas.local', port: 3551 });
  assert.deepEqual(addressOf({ protocol: 'nut', host: '10.0.0.2', port: 13493 }), { host: '10.0.0.2', port: 13493 });
});

test('a power cut through NUT: it begins, it is kept across restarts, it ends, and the power is back', async () => {
  forget();
  const dir = mkdtempSync(join(tmpdir(), 'ups-test-'));
  const { upsd, now } = await switchable('nut-vars-online.txt');
  try {
    const o = opts({ host: '127.0.0.1', port: upsd.port, ups: 'dummy' });
    const read = (at: number) => readUps(o, { now: at, dataDir: dir, profile: 'rack', timeoutMs: 2000 });
    const on = await read(t0);
    assert.equal(on.online, true);
    assert.equal(on.since, undefined);
    assert.deepEqual(on.outages, []);
    assert.deepEqual(on.served, [{ name: 'dummy', description: 'Test UPS in a container' }]);
    assert.equal(on.history.length, 1);
    // The power goes.
    now.vars = 'nut-vars-on-battery.txt';
    const ob = await read(t0 + MIN);
    assert.equal(ob.onBattery, true);
    assert.equal(ob.since, t0 + MIN);
    assert.deepEqual(ob.outages, [{ from: t0 + MIN }]);
    const saved = JSON.parse(readFileSync(join(dir, 'outages.json'), 'utf8'));
    assert.equal(Object.keys(saved).length, 1);
    // Kiosko restarts mid-cut: the cut is still the same one.
    forget();
    now.vars = 'nut-vars-low-battery.txt';
    const lb = await read(t0 + 5 * MIN);
    assert.equal(lb.lowBattery, true);
    assert.equal(lb.since, t0 + MIN);
    assert.equal(lb.outages.length, 1);
    // upsd loses the driver for a while: no contact, the cut untouched.
    now.vars = 'nut-driver-not-connected.txt';
    const lost = await read(t0 + 6 * MIN);
    assert.equal(lost.lost, true);
    assert.equal(lost.since, t0 + MIN);
    // upsd no longer says the model: the last one known still names the UPS.
    assert.equal(lost.model, 'Eaton 5E 1100i');
    assert.deepEqual(sourceAlerts(stateSource, { data: lost, now: t0 + 6 * MIN }), []);
    // The power is back.
    now.vars = 'nut-vars-online.txt';
    const back = await read(t0 + 9 * MIN);
    assert.equal(back.onBattery, false);
    assert.equal(back.since, undefined);
    assert.deepEqual(back.outages, [{ from: t0 + MIN, to: t0 + 9 * MIN }]);
    // The history is this session's reads (not the one lost), in order.
    assert.deepEqual(back.history.map((x) => x.t), [t0 + 5 * MIN, t0 + 9 * MIN]);
    forget();
    const later = await read(t0 + 20 * MIN);
    assert.deepEqual(later.outages, [{ from: t0 + MIN, to: t0 + 9 * MIN }]);
  } finally {
    await upsd.close();
    rmSync(dir, { recursive: true, force: true });
    forget();
  }
});

test('an unknown UPS name is an error; without a name, the first upsd serves', async () => {
  forget();
  const { upsd } = await switchable('nut-vars-online.txt');
  try {
    const d = { now: t0, dataDir: '', timeoutMs: 2000 };
    await assert.rejects(readUps(opts({ host: '127.0.0.1', port: upsd.port, ups: 'garage' }), d), (e: unknown) => e instanceof NutError && e.code === 'UNKNOWN-UPS');
    const first = await readUps(opts({ host: '127.0.0.1', port: upsd.port, ups: '' }), d);
    assert.equal(first.name, 'dummy');
    assert.deepEqual(stateSource.choices!.ups!(first, { locale: 'en', t: (x: unknown) => en(x) ?? '' } as never), [{ value: 'dummy', label: 'dummy · Test UPS in a container' }]);
  } finally {
    await upsd.close();
    forget();
  }
});

test('apcupsd: the cut dated from when the UPS says it went on battery; no contact said as such', async () => {
  forget();
  let answer = 'apcupsd-onbatt.bin';
  const nis = await fakeNis(() => answer);
  try {
    const o = opts({ protocol: 'apcupsd', host: '127.0.0.1', port: nis.port });
    const ob = await readUps(o, { now: t0, dataDir: '', timeoutMs: 2000 });
    assert.equal(ob.protocol, 'apcupsd');
    assert.equal(ob.since, t0 - 4000);
    assert.equal(ob.charge, 83);
    answer = 'apcupsd-commlost.bin';
    const lost = await readUps(o, { now: t0 + MIN, dataDir: '', timeoutMs: 2000 });
    assert.equal(lost.lost, true);
    answer = 'apcupsd-online.bin';
    const back = await readUps(o, { now: t0 + 2 * MIN, dataDir: '', timeoutMs: 2000 });
    assert.deepEqual(back.outages, [{ from: t0 - 4000, to: t0 + 2 * MIN }]);
  } finally {
    await nis.close();
    forget();
  }
});

test('two UPSs never share an alert id', () => {
  assert.equal(upsKey({ protocol: 'nut', host: '', port: 0, ups: '' }), 'localhost-3493');
  assert.equal(upsKey({ protocol: 'nut', host: 'nas.local', port: 0, ups: 'rack' }), 'nas.local-3493-rack');
  assert.equal(upsKey({ protocol: 'apcupsd', host: 'fe80::1', port: 0, ups: '' }), 'fe80-1-3551');
  const d = demoOnBattery(t0);
  const ids = (o: Partial<SourceOptions>) => sourceAlerts(stateSource, { data: d, now: t0, options: o }).map((a) => a.id);
  assert.notDeepEqual(ids({ host: 'nas.local', ups: 'rack' }), ids({ host: 'nas.local', ups: 'office' }));
  assert.notDeepEqual(ids({ host: 'nas.local' }), ids({ host: 'pi.local' }));
});

test('the alerts: a cut warns with the charge and the time left, in each language', () => {
  const now = t0;
  const d = demoOnBattery(now);
  const [a, ...rest] = sourceAlerts(stateSource, { data: d, now });
  assert.equal(rest.length, 0);
  assert.equal(a!.id, `battery-${d.since}${AT}`);
  assert.equal(a!.level, 'warn');
  assert.equal(en(a!.title), 'Power cut');
  assert.equal(en(a!.text), '14\u00a0min left on battery · 64%');
  assert.equal(es(a!.text), 'Quedan 14\u00a0min de batería · 64\u00a0%');
  assert.equal(a!.icon, 'zap');
  assert.equal(a!.sound, 'chime');
});

test('the alerts: low battery is critical, with a new id so it shows again', () => {
  const d: UpsData = { ...demoOnBattery(t0), lowBattery: true, charge: 9, runtimeS: 95 };
  const [a] = sourceAlerts(stateSource, { data: d, now: t0 });
  assert.equal(a!.id, `low-${d.since}${AT}`);
  assert.equal(a!.level, 'critical');
  assert.equal(en(a!.title), 'UPS battery low');
  assert.equal(en(a!.text), '2\u00a0min left on battery · 9%');
  // Without figures: that it will shut down soon.
  const bare = sourceAlerts(stateSource, { data: { ...d, charge: undefined, runtimeS: undefined }, now: t0 });
  assert.equal(en(bare[0]!.text), 'It will shut down soon');
  assert.equal(a!.icon, 'octagon-alert');
});

test('the alerts: the power back, for five minutes', () => {
  const to = t0 - 2 * MIN;
  const d: UpsData = { ...demoState(t0), outages: [{ from: to - 4 * MIN - 20_000, to }] };
  const [a] = sourceAlerts(stateSource, { data: d, now: t0 });
  assert.equal(a!.id, `back-${to}${AT}`);
  assert.equal(a!.level, 'info');
  assert.equal(en(a!.title), 'Power is back');
  assert.equal(en(a!.text), 'Out for 4\u00a0min');
  assert.equal(a!.expiresAt, to + BACK_MS);
  assert.deepEqual(sourceAlerts(stateSource, { data: d, now: to + BACK_MS + 1 }), []);
});

test('the alerts: overload and a battery to replace; nothing when all is well or out of contact', () => {
  const over: UpsData = { ...demoState(t0), overload: true, overloadSince: t0 - MIN };
  assert.deepEqual(sourceAlerts(stateSource, { data: over, now: t0 }).map((a) => [a.id, a.level]), [[`overload-${t0 - MIN}${AT}`, 'warn']]);
  const rb: UpsData = { ...demoState(t0), replaceBattery: true };
  const [r] = sourceAlerts(stateSource, { data: rb, now: t0 });
  assert.equal(r!.id, `replace-battery${AT}`);
  assert.equal(r!.level, 'info');
  assert.equal(r!.text, 'Eaton 5E 1100i');
  assert.deepEqual(sourceAlerts(stateSource, { now: t0 }), []);
  assert.deepEqual(sourceAlerts(stateSource, { data: { ...demoOnBattery(t0), lost: true }, now: t0 }), []);
  assert.deepEqual(sourceAlerts(stateSource, { data: undefined, demo: false, now: t0 }), []);
});

test('the source: shared, in profiles, watched in the background when asked, asked every 15 s', () => {
  assert.equal(stateSource.profiles, true);
  assert.equal(stateSource.background, true);
  assert.equal(stateSource.intervalMs, 15_000);
  assert.ok(stateSource.alerts);
  assert.ok(stateSource.demo);
  assert.equal(sourceOptions.default.host, 'localhost');
  assert.equal(sourceOptions.default.protocol, 'nut');
});
