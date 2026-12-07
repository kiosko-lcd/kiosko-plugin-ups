import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStatus, records } from './apcupsd.ts';
import { parseListVar } from './nut.ts';
import { fromApcupsd, fromNut, troubled } from './status.ts';
import { fixture, text } from './test-servers.ts';

const nut = (name: string) => fromNut('dummy', parseListVar(text(name), 'dummy'));
const apc = (name: string) => fromApcupsd(parseStatus(records(fixture(name)).lines));

test('NUT on mains: charge, time, load, watts from the nominal power, voltages, the model', () => {
  const s = nut('nut-vars-online.txt');
  assert.equal(s.name, 'dummy');
  assert.equal(s.model, 'Eaton 5E 1100i');
  assert.equal(s.online, true);
  assert.equal(s.onBattery, false);
  assert.equal(s.charge, 100);
  assert.equal(s.runtimeS, 2460);
  assert.equal(s.load, 23);
  assert.equal(s.nominalW, 660);
  assert.equal(s.watts, 152);
  assert.equal(s.inputV, 231);
  assert.equal(s.outputV, 230);
  assert.equal(troubled(s), false);
});

test('NUT on battery, then low', () => {
  const ob = nut('nut-vars-on-battery.txt');
  assert.equal(ob.onBattery, true);
  assert.equal(ob.online, false);
  assert.equal(ob.lowBattery, false);
  assert.equal(ob.charge, 64);
  assert.equal(ob.runtimeS, 840);
  assert.equal(ob.inputV, 0);
  assert.equal(troubled(ob), true);
  const lb = nut('nut-vars-low-battery.txt');
  assert.equal(lb.onBattery, true);
  assert.equal(lb.lowBattery, true);
  assert.equal(lb.charge, 9);
  assert.equal(lb.runtimeS, 95);
});

test('NUT: the battery to replace, charging, and the UPS’s own alarm', () => {
  const s = nut('nut-vars-replace-battery.txt');
  assert.equal(s.replaceBattery, true);
  assert.equal(s.charging, true);
  assert.equal(s.online, true);
  assert.equal(s.alarm, 'Replace battery!');
  assert.equal(troubled(s), true);
});

test('NUT: the rest of the status words, and none at all', () => {
  const st = (status: string, more: Record<string, string> = {}) => fromNut('x', { 'ups.status': status, ...more });
  assert.equal(st('OL OVER').overload, true);
  assert.equal(st('OL BYPASS').unprotected, true);
  assert.equal(st('OFF').unprotected, true);
  assert.equal(st('OB LB FSD').shuttingDown, true);
  assert.equal(fromNut('x', {}).lost, true);
  // Measured watts win over the nominal share; the load stays within 0–100.
  const w = st('OL', { 'ups.realpower': '87', 'ups.load': '130', 'ups.realpower.nominal': '600' });
  assert.equal(w.watts, 87);
  assert.equal(w.load, 100);
  // No numbers: nothing made up.
  const bare = st('OL');
  assert.equal(bare.charge, undefined);
  assert.equal(bare.watts, undefined);
  assert.equal('charge' in bare, false);
});

test('apcupsd on mains, on battery and shutting down, as a real one said them', () => {
  const ol = apc('apcupsd-online.bin');
  assert.equal(ol.name, 'office');
  assert.equal(ol.model, 'Back-UPS XS 950U');
  assert.equal(ol.online, true);
  assert.equal(ol.charging, false);
  assert.equal(ol.charge, 100);
  assert.equal(ol.runtimeS, Math.round(38.2 * 60));
  assert.equal(ol.load, 18);
  assert.equal(ol.watts, 86);
  assert.equal(ol.inputV, 230);
  const ob = apc('apcupsd-onbatt.bin');
  assert.equal(ob.onBattery, true);
  assert.equal(ob.online, false);
  assert.equal(ob.charge, 83);
  assert.equal(ob.runtimeS, 1650);
  const sd = apc('apcupsd-lowbatt.bin');
  // SHUTTING DOWN alone: on battery all the same (it has been for 12 s), and low.
  assert.equal(sd.onBattery, true);
  assert.equal(sd.lowBattery, true);
  assert.equal(sd.shuttingDown, true);
  assert.equal(sd.charge, 4);
  assert.equal(sd.runtimeS, 120);
});

test('apcupsd that has lost the UPS: no figures, only that', () => {
  const s = apc('apcupsd-commlost.bin');
  assert.equal(s.lost, true);
  assert.equal(s.onBattery, false);
  assert.equal(s.charge, undefined);
  assert.equal(s.runtimeS, undefined);
  assert.equal(troubled(s), true);
});

test('apcupsd: charging is on mains with the battery not full; the other words', () => {
  const f = (status: string, more: Record<string, string> = {}) => fromApcupsd({ STATUS: status, ...more });
  assert.equal(f('ONLINE', { BCHARGE: '85.0 Percent' }).charging, true);
  assert.equal(f('ONLINE REPLACEBATT').replaceBattery, true);
  assert.equal(f('ONLINE OVERLOAD').overload, true);
  assert.equal(f('ONBATT LOWBATT').lowBattery, true);
});
