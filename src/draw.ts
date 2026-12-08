/** Drawing shared by the widgets: a head, a big value, a line under it, a bar, a battery and a sparkline. */
import type { Box, Graphics, RenderContext } from '@kiosko/sdk';
import type { Sample } from './source.ts';

export type Ctx = RenderContext<any, any>;

export interface Layout {
  head: Box;
  big: Box;
  line: Box;
  bar: Box;
}

/** Rows of a tile: the head, the big value, a line and a thin bar at the foot (`bar` false: none). */
export function layoutOf(box: Box, bar = true): Layout {
  const headH = Math.round(Math.max(12, Math.min(32, box.h * 0.15)));
  const lineH = Math.round(Math.max(14, Math.min(34, box.h * 0.14)));
  const barH = bar ? Math.max(3, Math.round(box.h * 0.035)) : 0;
  const gap = Math.round(Math.max(2, box.h * 0.03));
  const bigH = Math.max(10, box.h - headH - lineH - barH - gap * (bar ? 3 : 2));
  return {
    head: { x: box.x, y: box.y, w: box.w, h: headH },
    big: { x: box.x, y: box.y + headH + gap, w: box.w, h: bigH },
    line: { x: box.x, y: box.y + headH + gap * 2 + bigH, w: box.w, h: lineH },
    bar: { x: box.x, y: box.y + box.h - barH, w: box.w, h: barH },
  };
}

/** The head: a name on the left (small caps), a word on the right (bold, in its colour). */
export function drawHead(g: Graphics, ctx: Ctx, b: Box, left: string, right: string, rightColor: string): void {
  const { kit, theme } = ctx;
  const size = Math.round(b.h * 0.78);
  const lf = { size, family: theme.fonts.sans, color: theme.colors.inkDim, smallCaps: true, tracking: 0.6 };
  const rf = { size, family: theme.fonts.sansBold, color: rightColor };
  // The word on the right is what matters: smaller before it is cut.
  rf.size = Math.max(9, Math.min(size, kit.fitSize(g, right, b.w * 0.7, rf, 9)));
  const r = kit.truncate(g, right, b.w * 0.7, rf);
  const rw = r ? kit.measureTracked(g, r, rf) : 0;
  const y = b.y + size;
  if (r) kit.drawTracked(g, r, b.x + b.w, y, { ...rf, align: 'right' });
  const room = b.w - (rw ? rw + size * 0.8 : 0);
  if (left && room > size * 2) kit.drawTracked(g, kit.truncate(g, left, room, lf), b.x, y, lf);
}

/** The big value, as large as its box allows, with a battery before it when `battery` is given (0–100). */
export function drawBig(g: Graphics, ctx: Ctx, b: Box, text: string, color: string, battery?: { charge: number; color: string }): void {
  const { kit, theme } = ctx;
  const font = { size: 100, family: theme.fonts.sansBold, color };
  // Widths grow with the size: the text's at 100 px, the battery's (1.18 × the size, and a gap) likewise.
  const per = kit.measureTracked(g, text, font) / 100;
  const extra = battery ? 1.18 + 0.22 : 0;
  let size = Math.min(b.h * 0.92, (b.w - 2) / (per + extra));
  // Too narrow for both at a good size: the number alone.
  const withBattery = !!battery && size >= b.h * 0.45;
  if (!withBattery) size = Math.min(b.h * 0.92, (b.w - 2) / per);
  // A dash alone stands for "nothing to show": not a wall of ink, and its stroke kept inside.
  if (text === '—') size = Math.min(size, b.h * 0.5, b.w * 0.3);
  font.size = Math.max(10, Math.floor(size));
  const tw = kit.measureTracked(g, text, font);
  const glyphW = withBattery ? Math.round(font.size * 1.18) : 0;
  const gap = withBattery ? Math.round(font.size * 0.22) : 0;
  const x0 = b.x + Math.max(0, (b.w - tw - glyphW - gap) / 2);
  const base = b.y + b.h / 2 + font.size * 0.36;
  if (withBattery) drawBattery(g, ctx, { x: x0, y: base - font.size * 0.72, w: glyphW, h: Math.round(font.size * 0.62) }, battery!.charge, battery!.color);
  kit.drawTracked(g, kit.truncate(g, text, b.w - glyphW - gap, font), x0 + glyphW + gap, base, font);
}

/** A battery, its fill as full as `charge` (0–100). */
export function drawBattery(g: Graphics, ctx: Ctx, b: Box, charge: number, color: string): void {
  const c = ctx.theme.colors;
  const line = Math.max(1.5, b.h * 0.09);
  const nub = Math.max(2, Math.round(b.w * 0.07));
  const body = { x: b.x, y: b.y, w: b.w - nub, h: b.h };
  g.save();
  g.strokeStyle = c.inkDim;
  g.lineWidth = line;
  g.strokeRect(body.x + line / 2, body.y + line / 2, body.w - line, body.h - line);
  g.fillStyle = c.inkDim;
  g.fillRect(body.x + body.w, body.y + body.h * 0.3, nub, body.h * 0.4);
  const inset = line * 2;
  g.fillStyle = color;
  g.fillRect(body.x + inset, body.y + inset, Math.max(0, (body.w - 2 * inset) * Math.max(0, Math.min(1, charge / 100))), body.h - 2 * inset);
  g.restore();
}

/** A line of text: one part on the left, one on the right (each smaller before it is cut; the left one gives way). */
export function drawLine(g: Graphics, ctx: Ctx, b: Box, left: string, right: string, colors: { left: string; right: string }): void {
  const { kit, theme } = ctx;
  const size = Math.round(b.h * 0.74);
  const y = b.y + b.h / 2 + size * 0.36;
  const rf = { size, family: theme.fonts.sansBold, color: colors.right };
  const lf = { size, family: theme.fonts.sans, color: colors.left };
  let rw = 0;
  if (right) {
    rf.size = Math.max(9, Math.min(size, kit.fitSize(g, right, b.w * (left ? 0.55 : 1), rf, 9)));
    const r = kit.truncate(g, right, b.w * (left ? 0.55 : 1), rf);
    rw = kit.measureTracked(g, r, rf);
    kit.drawTracked(g, r, b.x + b.w, y, { ...rf, align: 'right' });
  }
  const room = b.w - (rw ? rw + size : 0);
  if (left && room > size * 2) {
    lf.size = Math.max(9, Math.min(size, kit.fitSize(g, left, room, lf, 9)));
    kit.drawTracked(g, kit.truncate(g, left, room, lf), b.x, y, lf);
  }
}

/** A thin bar, filled to `part` (0–1). */
export function drawBar(g: Graphics, ctx: Ctx, b: Box, part: number, color: string): void {
  if (b.h <= 0) return;
  g.save();
  g.fillStyle = ctx.theme.colors.surface;
  g.fillRect(b.x, b.y, b.w, b.h);
  g.fillStyle = color;
  g.fillRect(b.x, b.y, Math.round(b.w * Math.max(0, Math.min(1, part))), b.h);
  g.restore();
}

/**
 * The load of the last hour as a filled line of steps (a sample holds until
 * the next, the last until now), from 0 at the foot to a top a little over
 * its highest (at least 20 %). Nothing without a second of samples.
 */
export function drawSparkline(g: Graphics, ctx: Ctx, b: Box, samples: Sample[], now: number, spanMs: number, color: string): void {
  const start = now - spanMs;
  const all = samples.filter((s) => s.load !== undefined && s.t <= now);
  // The last sample before the hour holds at its start: the line begins there.
  const before = all.filter((s) => s.t <= start).at(-1);
  const pts = [...(before ? [{ ...before, t: start }] : []), ...all.filter((s) => s.t > start)];
  if (!pts.length || b.w < 8 || b.h < 8) return;
  // Each value holds until the next: the line ends now, at the last one.
  const end = { ...pts.at(-1)!, t: now };
  if (end.t - pts[0]!.t < 1_000) return;
  // Until there is an hour, what there is fills the width (five minutes at least), not a sliver at the right.
  const from = Math.max(start, Math.min(pts[0]!.t, now - 5 * 60_000));
  const span = now - from;
  const lw = Math.max(1.5, b.h * 0.025);
  // The line's own width stays inside the box.
  const inner = { x: b.x + lw, y: b.y + lw, w: b.w - 2 * lw, h: b.h - 2 * lw };
  const top = Math.max(20, Math.ceil(Math.max(...pts.map((s) => s.load!)) * 1.2));
  const x = (t: number) => inner.x + ((t - from) / span) * inner.w;
  const y = (v: number) => inner.y + inner.h - (Math.min(v, top) / top) * inner.h;
  // Steps: across at the old value, then up or down to the new one.
  const path = (from: 'move' | 'line') => {
    g[from === 'move' ? 'moveTo' : 'lineTo'](x(pts[0]!.t), y(pts[0]!.load!));
    for (let i = 1; i < pts.length; i++) {
      g.lineTo(x(pts[i]!.t), y(pts[i - 1]!.load!));
      g.lineTo(x(pts[i]!.t), y(pts[i]!.load!));
    }
    g.lineTo(x(end.t), y(end.load!));
  };
  g.save();
  g.beginPath();
  g.moveTo(x(pts[0]!.t), b.y + b.h);
  path('line');
  g.lineTo(x(end.t), b.y + b.h);
  g.closePath();
  g.globalAlpha = 0.25;
  g.fillStyle = color;
  g.fill();
  g.globalAlpha = 1;
  g.beginPath();
  path('move');
  g.strokeStyle = color;
  g.lineWidth = lw;
  g.lineJoin = 'round';
  g.stroke();
  // The foot.
  g.fillStyle = ctx.theme.colors.inkFaint;
  g.globalAlpha = 0.6;
  g.fillRect(b.x, b.y + b.h - 1, b.w, 1);
  g.restore();
}

const numbers = new Map<string, Intl.NumberFormat>();
const percents = new Map<string, Intl.NumberFormat>();
const dates = new Map<string, Intl.DateTimeFormat>();

/** A whole number in the screen's language (`1,234`, `1.234`): the format kept per language, not made at every paint. */
export function wholeNumber(n: number, locale: string): string {
  let f = numbers.get(locale);
  if (!f) numbers.set(locale, (f = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 })));
  return f.format(Math.round(n));
}

/** A whole percentage in the screen's language (`64%`, `64 %`). */
export function percent(n: number, locale: string): string {
  let f = percents.get(locale);
  if (!f) percents.set(locale, (f = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 })));
  return f.format(Math.round(n) / 100);
}

/** A day, short, in the screen's language (`5 Dec`, `5. Dez.`, `12月5日`). */
export function shortDate(at: number, locale: string): string {
  let f = dates.get(locale);
  if (!f) dates.set(locale, (f = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' })));
  return f.format(at);
}
