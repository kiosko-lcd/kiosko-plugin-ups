/**
 * The pictures of the README and the store (docs/*.png), painted by Kiosko's
 * own compositor with the widgets' samples (a made-up UPS) at the sizes
 * panels have: a card per widget, a power cut, a low battery, a 1920×462
 * bar, a small tile and a Kindle page in the e-ink theme.
 *
 *   node --conditions=source scripts/screenshots.ts [folder]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { Registry, composePage, normalize, type Page } from '@kiosko/core';
import { themeById } from '@kiosko/sdk';
import core from '@kiosko/plugin-core';
import plugin from '../src/index.ts';
import { demoOnBattery, demoState } from '../src/demo.ts';

const registry = new Registry();
registry.add(core);
registry.add(plugin);
// An evening in Madrid.
process.env.TZ ??= 'Europe/Madrid';
const now = Date.parse('2026-12-09T19:47:00');
const out = new URL(process.argv[2] ? `file://${process.argv[2].replace(/\/?$/, '/')}` : '../docs/', import.meta.url);
mkdirSync(out, { recursive: true });

const cut = demoOnBattery(now);
const low = { ...demoOnBattery(now), lowBattery: true, charge: 9, runtimeS: 95, since: now - 31 * 60_000 };
const replace = { ...demoState(now), charging: true, charge: 71, runtimeS: 1490, replaceBattery: true };
const lost = { ...demoState(now), lost: true };

type Shot = { file: string; type: string; w: number; h: number; locale: string; theme: string; options?: Record<string, unknown>; state?: unknown };
const shots: Shot[] = [
  { file: 'status.png', type: 'ups/status', w: 320, h: 200, locale: 'en', theme: 'midnight' },
  { file: 'power.png', type: 'ups/power', w: 320, h: 200, locale: 'en', theme: 'midnight' },
  { file: 'status-cut.png', type: 'ups/status', w: 320, h: 200, locale: 'es', theme: 'midnight', state: cut },
  { file: 'status-low.png', type: 'ups/status', w: 320, h: 200, locale: 'de', theme: 'graphite', state: low },
  { file: 'status-replace.png', type: 'ups/status', w: 320, h: 200, locale: 'en', theme: 'graphite', state: replace },
  { file: 'power-bar.png', type: 'ups/power', w: 1920, h: 462, locale: 'en', theme: 'midnight' },
  { file: 'status-small.png', type: 'ups/status', w: 160, h: 90, locale: 'zh-Hant', theme: 'midnight', state: cut },
  { file: 'status-lost.png', type: 'ups/status', w: 240, h: 150, locale: 'zh-Hans', theme: 'midnight', state: lost },
  { file: 'power-kindle.png', type: 'ups/power', w: 600, h: 800, locale: 'en', theme: 'ink', state: cut },
];
for (const s of shots) {
  const cfg = normalize({ locale: s.locale, theme: s.theme });
  const theme = themeById(s.theme);
  const page: Page = {
    id: 'p',
    name: 'p',
    grid: { cols: 1, rows: 1, gap: 0, padding: 0 },
    gravity: 'none',
    background: { color: theme.colors.bg },
    tiles: [{ id: 't', x: 0, y: 0, w: 1, h: 1, widgets: [{ id: 'w', type: s.type, options: s.options ?? {} }], rotateMs: 0, chrome: 'auto' }],
  };
  const r = composePage({
    cfg,
    screen: { width: s.w, height: s.h, pixelShift: { enabled: false, amplitude: 0, periodMs: 1 } },
    page,
    theme,
    registry,
    now,
    working: true,
    dataOf: () => undefined,
    sourcesOf: (types) => Object.fromEntries((types ?? []).map((t) => [t, s.state])),
    preview: true,
    demo: true,
    noShift: true,
  });
  writeFileSync(new URL(s.file, out), r.canvas.toBuffer('image/png'));
  console.log(new URL(s.file, out).pathname);
}
