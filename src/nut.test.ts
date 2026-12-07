import { test } from 'node:test';
import assert from 'node:assert/strict';
import { converse, NutError, parseListUps, parseListVar, readNut, words } from './nut.ts';
import { fakeUpsd, text, upsdWith } from './test-servers.ts';

const ask = (port: number, timeoutMs = 2000) => ({ host: '127.0.0.1', port, timeoutMs });

test('a line in words: a quoted one is one word, with its escapes undone', () => {
  assert.deepEqual(words('VAR dummy ups.status "OB DISCHRG LB"'), ['VAR', 'dummy', 'ups.status', 'OB DISCHRG LB']);
  assert.deepEqual(words('UPS rack "An \\"Eaton\\" at the back\\\\"'), ['UPS', 'rack', 'An "Eaton" at the back\\']);
  assert.deepEqual(words('VAR dummy ups.alarm ""'), ['VAR', 'dummy', 'ups.alarm', '']);
  assert.deepEqual(words('  END   LIST  UPS '), ['END', 'LIST', 'UPS']);
});

test('LIST UPS and LIST VAR, as a real upsd answered them', () => {
  assert.deepEqual(parseListUps(text('nut-list-ups.txt')), [{ name: 'dummy', description: 'Test UPS in a container' }]);
  const vars = parseListVar(text('nut-vars-on-battery.txt'), 'dummy');
  assert.equal(vars['ups.status'], 'OB DISCHRG');
  assert.equal(vars['battery.charge'], '64');
  assert.equal(vars['battery.runtime'], '840');
  assert.equal(vars['device.model'], '5E 1100i');
  assert.equal(Object.keys(vars).length, 24);
  // Another UPS's lines are not this one's.
  assert.deepEqual(parseListVar(text('nut-vars-online.txt'), 'other'), {});
});

test('an ERR answer throws, with upsd’s code', () => {
  assert.throws(() => parseListVar(text('nut-unknown-ups.txt'), 'nope'), (e: unknown) => e instanceof NutError && e.code === 'UNKNOWN-UPS');
  assert.throws(() => parseListVar(text('nut-driver-not-connected.txt'), 'dummy'), (e: unknown) => e instanceof NutError && e.code === 'DRIVER-NOT-CONNECTED');
});

test('one conversation: the commands in order, each answer whole even when it comes in pieces, then LOGOUT', async () => {
  const upsd = await upsdWith('nut-vars-online.txt', { trickle: 7 });
  try {
    const [list, vars] = await converse(ask(upsd.port), ['LIST UPS', 'LIST VAR dummy']);
    assert.equal(list, text('nut-list-ups.txt').trimEnd());
    assert.equal(vars, text('nut-vars-online.txt').trimEnd());
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(upsd.asked, ['LIST UPS', 'LIST VAR dummy', 'LOGOUT']);
  } finally {
    await upsd.close();
  }
});

test('readNut: by name in one round trip; without one, the first upsd serves', async () => {
  const upsd = await upsdWith('nut-vars-online.txt');
  try {
    const named = await readNut(ask(upsd.port), 'dummy');
    assert.equal(named.ups.name, 'dummy');
    assert.equal(named.ups.description, 'Test UPS in a container');
    assert.equal(named.vars['ups.status'], 'OL');
    assert.equal(upsd.connections, 1);
    const first = await readNut(ask(upsd.port), '');
    assert.equal(first.ups.name, 'dummy');
    assert.equal(first.vars['battery.charge'], '100');
    await assert.rejects(readNut(ask(upsd.port), 'nope'), (e: unknown) => e instanceof NutError && e.code === 'UNKNOWN-UPS');
  } finally {
    await upsd.close();
  }
});

test('a name that is not a NUT name never reaches upsd', async () => {
  const upsd = await upsdWith('nut-vars-online.txt');
  try {
    await assert.rejects(readNut(ask(upsd.port), 'dummy\nFSD dummy'), /not a UPS name/);
    await assert.rejects(readNut(ask(upsd.port), 'a b'), /not a UPS name/);
    assert.deepEqual(upsd.asked, []);
  } finally {
    await upsd.close();
  }
});

test('no answer in time, a closed port, a stop asked: each an error, nothing hanging', async () => {
  const silent = await fakeUpsd(() => undefined, { silent: true });
  try {
    await assert.rejects(converse(ask(silent.port, 150), ['LIST UPS']), /no answer from 127\.0\.0\.1:\d+ in 0 s/);
  } finally {
    await silent.close();
  }
  await assert.rejects(converse(ask(silent.port), ['LIST UPS']), /ECONNREFUSED/);
  const upsd = await upsdWith('nut-vars-online.txt');
  try {
    const stop = new AbortController();
    stop.abort();
    await assert.rejects(converse({ ...ask(upsd.port), signal: stop.signal }, ['LIST UPS']), /aborted/);
  } finally {
    await upsd.close();
  }
});

test('an endless answer is cut off', async () => {
  const flood = await fakeUpsd((line) => (line === 'LIST UPS' ? `BEGIN LIST UPS\n${'UPS x "y"\n'.repeat(40_000)}` : undefined));
  try {
    await assert.rejects(converse(ask(flood.port), ['LIST UPS']), /more than 256 KB/);
  } finally {
    await flood.close();
  }
});
