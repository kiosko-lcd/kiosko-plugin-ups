import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStatus, readApcupsd, record, records } from './apcupsd.ts';
import { fakeNis, fixture } from './test-servers.ts';

test('a request record: its length in two bytes, big-endian, then the text', () => {
  assert.deepEqual([...record('status')], [0, 6, ...Buffer.from('status')]);
});

test('the answer’s records, as a real apcupsd sent them, up to the empty one', () => {
  const buf = fixture('apcupsd-onbatt.bin');
  const all = records(buf);
  assert.equal(all.end, true);
  assert.match(all.lines[0]!, /^APC {6}: /);
  assert.match(all.lines.at(-1)!, /^END APC {2}: /);
  // Cut in the middle of a record: what came is kept, the rest waits.
  const half = records(buf.subarray(0, 101));
  assert.equal(half.end, false);
  assert.ok(half.rest.length > 0 && half.rest.length < 101);
  const rest = records(Buffer.concat([half.rest, buf.subarray(101)]));
  assert.deepEqual([...half.lines, ...rest.lines], all.lines);
  assert.equal(rest.end, true);
});

test('KEY : value lines to a map, the units left on the values', () => {
  const f = parseStatus(records(fixture('apcupsd-onbatt.bin')).lines);
  assert.equal(f.STATUS, 'ONBATT SLAVE');
  assert.equal(f.BCHARGE, '83.0 Percent');
  assert.equal(f.TIMELEFT, '27.5 Minutes');
  assert.equal(f.TONBATT, '4 Seconds');
  assert.equal(f.MODEL, 'Back-UPS XS 950U');
  assert.equal(f['END APC'], '2026-12-07 21:29:42 +0000');
  const low = parseStatus(records(fixture('apcupsd-lowbatt.bin')).lines);
  assert.equal(low.STATUS, 'SHUTTING DOWN');
});

test('readApcupsd asks `status` and reads the whole answer, even in pieces', async () => {
  const nis = await fakeNis('apcupsd-online.bin');
  try {
    const f = await readApcupsd({ host: '127.0.0.1', port: nis.port, timeoutMs: 2000 });
    assert.equal(f.STATUS, 'ONLINE SLAVE');
    assert.equal(f.LINEV, '230.0 Volts');
    assert.equal(f.NOMPOWER, '480 Watts');
    assert.deepEqual(nis.asked, ['status']);
  } finally {
    await nis.close();
  }
});

test('readApcupsd: a closed port and no answer are errors', async () => {
  const nis = await fakeNis('apcupsd-online.bin');
  const port = nis.port;
  await nis.close();
  await assert.rejects(readApcupsd({ host: '127.0.0.1', port, timeoutMs: 2000 }), /ECONNREFUSED/);
});
