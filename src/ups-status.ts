/**
 * `ups/status`: the UPS at a glance. On mains: its battery and how long it
 * would last. On battery: the time left, big, in amber (red when low), and
 * since when. A battery to replace, an overload or no contact are said too.
 */
import { defineWidget, t, type Graphics } from '@kiosko/sdk';
import { drawBar, drawBig, drawHead, drawLine, layoutOf, percent, type Ctx } from './draw.ts';
import { demoState } from './demo.ts';
import { fill, L } from './i18n.ts';
import { STATE, upsOf, type UpsData } from './source.ts';
import { troubled } from './status.ts';
import { W } from './words.ts';

const options = t.object({
  label: t.string({
    maxLength: 40,
    label: L('Name', 'Nombre', 'Name', '名称', '名稱'),
    help: L('Empty: the UPS’s model.', 'Vacío: el modelo del SAI.', 'Leer: das Modell der USV.', '留空：UPS 的型号。', '留空：UPS 的型號。'),
  }),
  onlyWhenTroubled: t.boolean({
    label: L('Only when something is wrong', 'Solo cuando algo va mal', 'Nur, wenn etwas nicht stimmt', '仅在出问题时显示', '僅在出問題時顯示'),
    help: L(
      'On battery, battery low or to replace, overload, no contact. The alerts come all the same.',
      'Con batería, batería baja o que cambiar, sobrecarga, sin contacto. Los avisos llegan igual.',
      'Batteriebetrieb, Akku schwach oder zu tauschen, Überlast, keine Verbindung. Die Meldungen kommen trotzdem.',
      '电池供电、电量低或需更换电池、过载、无法联系。提醒照常发出。',
      '電池供電、電量低或需更換電池、過載、無法聯絡。提醒照常發出。',
    ),
  }),
});
type Opts = typeof options.default;

/** The state in a word, and its colour. */
export function stateWord(s: UpsData, c: Ctx['theme']['colors']): { word: (typeof W)[keyof typeof W]; color: string } {
  if (s.lost) return { word: W.noContact, color: c.inkDim };
  if (s.shuttingDown) return { word: W.shuttingDown, color: c.alert };
  if (s.onBattery && s.lowBattery) return { word: W.lowBattery, color: c.alert };
  // A self-test or a calibration: on battery on purpose, with the power there.
  if (s.onBattery && s.testing) return { word: W.testing, color: c.accent };
  if (s.onBattery) return { word: W.onBattery, color: c.warn };
  if (s.unprotected) return { word: W.unprotected, color: c.warn };
  if (s.charging) return { word: W.charging, color: c.accent };
  return { word: W.onMains, color: c.ok };
}

export const nameOf = (s: UpsData, label: string, t: Ctx['t']) => label.trim() || s.model || s.name || t(W.ups);

function render(g: Graphics, ctx: Ctx): void {
  const s = upsOf(ctx.sources);
  if (!s) return;
  const o = ctx.options as Opts;
  const c = ctx.theme.colors;
  const l = layoutOf(ctx.box, !s.lost && s.charge !== undefined && s.onBattery);
  const { word, color } = stateWord(s, c);
  drawHead(g, ctx, l.head, nameOf(s, o.label, ctx.t), ctx.t(word), color);
  const pct = (n: number) => percent(n, ctx.locale);
  const time = (sec: number) => ctx.fmt.duration(sec * 1000);
  if (s.lost) {
    drawBig(g, ctx, l.big, '—', c.inkFaint);
    drawLine(g, ctx, l.line, ctx.t(W.noContactLine), '', { left: c.inkDim, right: c.inkDim });
    return;
  }
  const loadText = s.load !== undefined ? fill(ctx.t(W.loadOf), { pct: pct(s.load) }) : '';
  if (s.onBattery) {
    // What matters now is the time left.
    const tone = s.lowBattery || s.shuttingDown ? c.alert : s.testing ? c.accent : c.warn;
    const big = s.runtimeS !== undefined ? time(s.runtimeS) : s.charge !== undefined ? pct(s.charge) : '—';
    drawBig(g, ctx, l.big, big, tone);
    // Since when, where there is room for it: a small tile keeps the charge whole rather than half of both.
    const since = s.since !== undefined && ctx.box.w >= 240 ? fill(ctx.t(W.since), { time: ctx.fmt.time(s.since) }) : '';
    const left = [s.runtimeS !== undefined && s.charge !== undefined ? pct(s.charge) : '', since].filter(Boolean).join(' · ');
    drawLine(g, ctx, l.line, left, s.overload ? ctx.t(W.overload) : loadText, { left: c.inkDim, right: s.overload ? c.alert : c.ink });
    if (s.charge !== undefined) drawBar(g, ctx, l.bar, s.charge / 100, tone);
    return;
  }
  const charge = s.charge ?? 0;
  drawBig(g, ctx, l.big, s.charge !== undefined ? pct(charge) : '—', c.ink, s.charge !== undefined ? { charge, color: s.charging ? c.accent : c.ok } : undefined);
  const left = s.replaceBattery ? ctx.t(W.replace) : s.runtimeS !== undefined ? fill(ctx.t(W.ofBattery), { time: time(s.runtimeS) }) : '';
  drawLine(g, ctx, l.line, left, s.overload ? ctx.t(W.overload) : loadText, { left: s.replaceBattery ? c.warn : c.inkDim, right: s.overload ? c.alert : c.ink });
}

export const status = defineWidget({
  id: 'status',
  name: L('UPS', 'SAI', 'USV', 'UPS', 'UPS'),
  description: L(
    'Your UPS at a glance: on mains, its battery and how long it would last; when the power goes, the time left, big, and since when. Says when the battery is low or should be replaced, an overload, or no contact. From NUT or apcupsd.',
    'Tu SAI de un vistazo: con red, su batería y cuánto aguantaría; cuando se va la luz, el tiempo que queda, en grande, y desde cuándo. Avisa de batería baja o que cambiar, sobrecarga o sin contacto. Desde NUT o apcupsd.',
    'Deine USV auf einen Blick: am Netz ihr Akku und wie lange er reichen würde; fällt der Strom aus, die Restzeit groß und seit wann. Zeigt schwachen oder zu tauschenden Akku, Überlast oder fehlende Verbindung. Über NUT oder apcupsd.',
    'UPS 一目了然：市电供电时显示电池电量及可支撑时间；停电时以大字显示剩余时间及停电开始时间。电量低、需更换电池、过载或无法联系时也会显示。数据来自 NUT 或 apcupsd。',
    'UPS 一目了然：市電供電時顯示電池電量及可支撐時間；停電時以大字顯示剩餘時間及停電開始時間。電量低、需更換電池、過載或無法聯絡時也會顯示。資料來自 NUT 或 apcupsd。',
  ),
  icon: 'battery-charging',
  category: 'system',
  tags: ['ups', 'sai', 'power', 'battery', 'nut', 'apcupsd', 'homelab'],
  size: { min: { w: 160, h: 90 }, preferred: { w: 320, h: 200 } },
  options,
  sources: [STATE],
  redraw: ({ sources }) => (upsOf(sources)?.onBattery ? 'minute' : 'never'),
  visible: ({ sources, options }) => {
    const s = upsOf(sources);
    return !options.onlyWhenTroubled || !s || troubled(s);
  },
  urgent: ({ sources }) => {
    const s = upsOf(sources);
    return !!s && !s.lost && ((s.onBattery && !s.testing) || s.overload || s.shuttingDown);
  },
  idle: ({ sources }) => {
    const s = upsOf(sources);
    return !!s && !troubled(s) && !s.charging;
  },
  render: (g, ctx) => render(g, ctx),
  demo: ({ now }) => ({ sources: { [STATE]: demoState(now) } }),
});
