/**
 * `ups/power`: what the UPS carries: watts (or its load) big, the load of
 * the last hour as a line, the mains voltage, and the last power cut.
 */
import { defineWidget, t, type Box, type Graphics } from '@kiosko/sdk';
import { drawBig, drawHead, drawLine, drawSparkline, percent, shortDate, wholeNumber, type Ctx } from './draw.ts';
import { demoState } from './demo.ts';
import { fill, L } from './i18n.ts';
import { HISTORY_MS, STATE, upsOf, type UpsData } from './source.ts';
import { troubled } from './status.ts';
import { W } from './words.ts';

const options = t.object({
  showHistory: t.boolean({
    default: true,
    label: L('Show the last hour', 'Mostrar la última hora', 'Letzte Stunde zeigen', '显示最近一小时', '顯示最近一小時'),
    help: L('The load since the widget came on, up to an hour.', 'La carga desde que el widget está puesto, hasta una hora.', 'Die Last, seit das Widget läuft, bis zu einer Stunde.', '小组件开启以来的负载，最多一小时。', '小工具開啟以來的負載，最多一小時。'),
  }),
});
type Opts = typeof options.default;

/** The last cut: "Last cut 5 Dec, 4 min" (today: at what time), or none seen. */
export function lastCut(s: UpsData, ctx: Ctx): string {
  const last = s.outages.find((x) => x.to !== undefined);
  if (!last) return ctx.t(W.noCuts);
  const today = new Date(last.from).toDateString() === new Date(ctx.now).toDateString();
  return fill(ctx.t(W.lastCut), { when: today ? ctx.fmt.time(last.from) : shortDate(last.from, ctx.locale), length: ctx.fmt.duration(Math.max(60_000, last.to! - last.from), { round: 'nearest', compact: true }) });
}

function render(g: Graphics, ctx: Ctx): void {
  const s = upsOf(ctx.sources);
  if (!s) return;
  const o = ctx.options as Opts;
  const c = ctx.theme.colors;
  const box = ctx.box;
  const loadPct = s.load !== undefined ? percent(s.load, ctx.locale) : '';
  const big = s.lost ? '—' : s.watts !== undefined ? `${wholeNumber(s.watts, ctx.locale)} W` : loadPct || '—';
  const right = s.lost ? ctx.t(W.noContact) : s.watts !== undefined ? loadPct : '';
  const tone = s.lost ? c.inkFaint : s.overload ? c.alert : c.ink;
  // On battery the input is nothing: the line says since when instead.
  const input = s.inputV !== undefined && !s.lost && !s.onBattery ? fill(ctx.t(W.input), { v: String(Math.round(s.inputV)) }) : '';
  const cut = s.onBattery && s.since !== undefined ? fill(ctx.t(W.onBatterySince), { time: ctx.fmt.time(s.since) }) : lastCut(s, ctx);
  const cutColor = s.onBattery ? c.warn : c.inkDim;
  const headH = Math.round(Math.max(12, Math.min(32, box.h * 0.15)));
  const lineH = Math.round(Math.max(14, Math.min(34, box.h * 0.14)));
  const gap = Math.round(Math.max(2, box.h * 0.03));
  const history = o.showHistory && !s.lost;
  // A wide bar: the figures on the left, the hour on the right.
  if (box.w > 2.6 * box.h && history) {
    const lw = Math.round(box.w * 0.36);
    const left: Box = { x: box.x, y: box.y, w: lw, h: box.h };
    const rx = box.x + lw + Math.round(box.h * 0.12);
    const chart: Box = { x: rx, y: box.y + headH + gap, w: box.x + box.w - rx, h: box.h - headH - lineH - 2 * gap };
    drawHead(g, ctx, { x: left.x, y: left.y, w: lw, h: headH }, ctx.t(W.load), right, tone);
    drawBig(g, ctx, { x: left.x, y: left.y + headH + gap, w: lw, h: box.h - headH - lineH - 2 * gap }, big, tone);
    drawLine(g, ctx, { x: left.x, y: box.y + box.h - lineH, w: lw, h: lineH }, input, '', { left: c.inkDim, right: c.inkDim });
    drawSparkline(g, ctx, chart, s.history, ctx.now, HISTORY_MS, s.overload ? c.alert : c.accent);
    drawLine(g, ctx, { x: rx, y: box.y + box.h - lineH, w: chart.w, h: lineH }, '', cut, { left: c.inkDim, right: cutColor });
    return;
  }
  drawHead(g, ctx, { x: box.x, y: box.y, w: box.w, h: headH }, ctx.t(W.load), right, s.lost ? c.inkDim : tone);
  const rest = box.h - headH - lineH - 2 * gap;
  const sparkH = history && rest > 60 ? Math.round(rest * 0.42) : 0;
  const bigH = rest - sparkH - (sparkH ? gap : 0);
  drawBig(g, ctx, { x: box.x, y: box.y + headH + gap, w: box.w, h: bigH }, big, tone);
  if (sparkH) drawSparkline(g, ctx, { x: box.x, y: box.y + headH + gap + bigH + gap, w: box.w, h: sparkH }, s.history, ctx.now, HISTORY_MS, s.overload ? c.alert : c.accent);
  drawLine(g, ctx, { x: box.x, y: box.y + box.h - lineH, w: box.w, h: lineH }, input, cut, { left: c.inkDim, right: cutColor });
}

export const power = defineWidget({
  id: 'power',
  name: L('UPS load', 'Consumo del SAI', 'USV-Last', 'UPS 负载', 'UPS 負載'),
  description: L(
    'What your UPS carries: the watts (or its load) big, the load of the last hour as a line, the mains voltage and the last power cut. From NUT or apcupsd.',
    'Lo que lleva tu SAI: los vatios (o su carga) en grande, la carga de la última hora como una línea, la tensión de red y el último corte de luz. Desde NUT o apcupsd.',
    'Was deine USV trägt: die Watt (oder ihre Last) groß, die Last der letzten Stunde als Linie, die Netzspannung und der letzte Stromausfall. Über NUT oder apcupsd.',
    'UPS 的负载：以大字显示功率（或负载百分比），最近一小时的负载曲线、市电电压以及上次停电。数据来自 NUT 或 apcupsd。',
    'UPS 的負載：以大字顯示功率（或負載百分比），最近一小時的負載曲線、市電電壓以及上次停電。資料來自 NUT 或 apcupsd。',
  ),
  icon: 'plug-zap',
  category: 'system',
  tags: ['ups', 'sai', 'power', 'watts', 'load', 'nut', 'apcupsd', 'homelab'],
  size: { min: { w: 160, h: 90 }, preferred: { w: 320, h: 200 } },
  options,
  sources: [STATE],
  // The hour moves on: once a minute while it is drawn; otherwise only when the figures change.
  redraw: ({ options }) => ((options as Opts).showHistory ? 'minute' : 'never'),
  idle: ({ sources }) => {
    const s = upsOf(sources);
    return !!s && !troubled(s);
  },
  render: (g, ctx) => render(g, ctx),
  demo: ({ now }) => ({ sources: { [STATE]: demoState(now) } }),
});
