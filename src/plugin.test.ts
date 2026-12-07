import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import plugin from './index.ts';
import { VERSION } from './version.ts';

const json = (file: string) => JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));

test('one version everywhere: package.json, the manifest and the plugin', () => {
  const pkg = json('package.json');
  assert.match(pkg.version, /^\d+\.\d+\.\d+$/);
  assert.equal(plugin.version, pkg.version);
  assert.equal(json('kiosko-manifest.json').version, pkg.version);
  assert.equal(VERSION, pkg.version);
  assert.equal(pkg.kiosko.id, plugin.id);
  assert.equal(pkg.kiosko.sdk, plugin.sdk);
  assert.deepEqual(pkg.kiosko.languages, plugin.languages);
  assert.deepEqual(pkg.kiosko.requires, plugin.requires);
});

test('it asks only for the server the person names, needs alerts, and speaks five languages', () => {
  assert.deepEqual(plugin.permissions, { network: ['user'] });
  assert.deepEqual(plugin.requires, ['alerts']);
  assert.deepEqual(plugin.languages, ['en', 'es', 'de', 'zh-Hant', 'zh-Hans']);
});

test('every widget has a demo and reads the shared UPS; nothing of its own is fetched', () => {
  for (const w of plugin.widgets ?? []) {
    assert.ok(w.demo, w.id);
    assert.deepEqual(w.sources, ['ups/state'], w.id);
    assert.equal(w.fetch, undefined, w.id);
  }
  assert.deepEqual((plugin.sources ?? []).map((s) => s.id), ['state']);
});

test('every text the person sees is in the five languages', () => {
  const langs = ['en', 'es', 'de', 'zh-Hans', 'zh-Hant'];
  const missing: string[] = [];
  const walk = (v: unknown, path: string) => {
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if ('en' in o && typeof o.en === 'string') {
      for (const l of langs) if (typeof o[l] !== 'string' || !(o[l] as string).trim()) missing.push(`${path}.${l}`);
      return;
    }
    for (const [k, x] of Object.entries(o)) if (typeof x !== 'function') walk(x, `${path}.${k}`);
  };
  walk(plugin, 'plugin');
  assert.deepEqual(missing, []);
});
