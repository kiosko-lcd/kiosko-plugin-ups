/**
 * The `ups/state` source: one UPS, asked every 15 seconds while a widget
 * shows it (or, with "Watch for alerts without a widget" on, always), from
 * NUT's upsd or apcupsd, on this computer or another. One profile per UPS.
 * Its alerts take the screens over when the power goes, the battery runs
 * low, and when the power is back.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineSource, t, type Alert } from '@kiosko/sdk';
import { APCUPSD_PORT, readApcupsd } from './apcupsd.ts';
import { demoState } from './demo.ts';
import { each, fill, L } from './i18n.ts';
import { NUT_PORT, NutError, readNut, type NutUps } from './nut.ts';
import { fromApcupsd, fromNut, type UpsState } from './status.ts';
import { A, lengthIn, pick } from './words.ts';

export const STATE = 'ups/state';

/** A power cut as seen: from when the UPS went on battery to when the power came back. */
export interface Outage {
  from: number;
  to?: number;
}

export interface Sample {
  t: number;
  load?: number;
  charge?: number;
}

/**
 * What the widgets get. No time of reading, and the figures rounded as they
 * are shown: a read that finds the UPS as it was gives the same data, and
 * nothing is painted again.
 */
export interface UpsData extends UpsState {
  protocol: 'nut' | 'apcupsd';
  /** NUT: the UPSs upsd serves. */
  served: NutUps[];
  /** On battery since (this cut). */
  since?: number;
  /** Overloaded since. */
  overloadSince?: number;
  /** The cuts seen, newest first (the one going on too). */
  outages: Outage[];
  /**
   * The load and charge of the last hour, oldest first: a sample each time
   * either changes (each holds until the next), and the one before the hour,
   * where the line starts.
   */
  history: Sample[];
}

/** Power cuts kept. */
const MAX_OUTAGES = 20;
/** History kept. */
export const HISTORY_MS = 60 * 60_000;
const MAX_SAMPLES = 720;
/** How long "Power is back" stays: long enough to be seen by who comes in, not a takeover for long. */
export const BACK_MS = 5 * 60_000;

export const sourceOptions = t.object({
  protocol: t.enum(['nut', 'apcupsd'] as const, {
    default: 'nut',
    label: L('Read from', 'Leer de', 'Lesen von', '读取自', '讀取自'),
    labels: {
      nut: L('NUT (Network UPS Tools, upsd)', 'NUT (Network UPS Tools, upsd)', 'NUT (Network UPS Tools, upsd)', 'NUT（Network UPS Tools，upsd）', 'NUT（Network UPS Tools，upsd）'),
      apcupsd: L('apcupsd (APC)', 'apcupsd (APC)', 'apcupsd (APC)', 'apcupsd（APC）', 'apcupsd（APC）'),
    },
  }),
  host: t.string({
    default: 'localhost',
    risk: 'network',
    placeholder: 'localhost',
    maxLength: 253,
    label: L('Server', 'Servidor', 'Server', '服务器', '伺服器'),
    help: L(
      'The computer the UPS is plugged into, where upsd or apcupsd runs: localhost if it is this one; otherwise its name or address (nas.local, 192.168.1.10). It must let this computer in (LISTEN in upsd.conf, NISIP in apcupsd.conf).',
      'El equipo al que va enchufado el SAI, donde corre upsd o apcupsd: localhost si es este; si no, su nombre o dirección (nas.local, 192.168.1.10). Tiene que dejar entrar a este equipo (LISTEN en upsd.conf, NISIP en apcupsd.conf).',
      'Der Rechner, an dem die USV hängt und upsd oder apcupsd läuft: localhost, wenn es dieser ist; sonst sein Name oder seine Adresse (nas.local, 192.168.1.10). Er muss diesen Rechner hereinlassen (LISTEN in upsd.conf, NISIP in apcupsd.conf).',
      'UPS 所连接、运行 upsd 或 apcupsd 的电脑：若是本机填 localhost；否则填它的名称或地址（nas.local、192.168.1.10）。它必须允许本机连接（upsd.conf 中的 LISTEN，apcupsd.conf 中的 NISIP）。',
      'UPS 所連接、執行 upsd 或 apcupsd 的電腦：若是本機填 localhost；否則填它的名稱或位址（nas.local、192.168.1.10）。它必須允許本機連線（upsd.conf 中的 LISTEN，apcupsd.conf 中的 NISIP）。',
    ),
  }),
  port: t.integer({
    min: 0,
    max: 65535,
    advanced: true,
    label: L('Port', 'Puerto', 'Port', '端口', '連接埠'),
    help: L('0: the usual one (3493 for NUT, 3551 for apcupsd).', '0: el de siempre (3493 para NUT, 3551 para apcupsd).', '0: der übliche (3493 für NUT, 3551 für apcupsd).', '0：默认端口（NUT 为 3493，apcupsd 为 3551）。', '0：預設連接埠（NUT 為 3493，apcupsd 為 3551）。'),
  }),
  ups: t.string({
    maxLength: 64,
    choices: { source: STATE, list: 'ups' },
    label: L('UPS (NUT)', 'SAI (NUT)', 'USV (NUT)', 'UPS（NUT）', 'UPS（NUT）'),
    help: L('Its name in upsd, as `upsc -l` lists it. Empty: the first one.', 'Su nombre en upsd, como lo lista `upsc -l`. Vacío: el primero.', 'Ihr Name in upsd, wie `upsc -l` ihn auflistet. Leer: die erste.', '它在 upsd 中的名称（`upsc -l` 列出的）。留空：第一个。', '它在 upsd 中的名稱（`upsc -l` 列出的）。留空：第一個。'),
  }),
});
export type SourceOptions = typeof sourceOptions.default;

/** What is kept between reads, and in the data folder across restarts. */
interface Kept {
  since?: number;
  /** During a cut, the last read on battery (on disk at most once a minute): where the cut ends if the reads stopped. */
  seen?: number;
  outages: Outage[];
}
/** By UPS (profile, server and name): the history (in memory only) and the cuts (also on disk). */
interface Memory {
  history: Sample[];
  overloadSince?: number;
  kept?: Kept;
  model?: string;
  /** The first of the reads on battery in a row, before a cut is believed. */
  firstOnBattery?: number;
  /** The last read, and the last time `seen` was written. */
  readAt: number;
  savedAt?: number;
}
const memory = new Map<string, Memory>();
/** A UPS not read for a day is forgotten (a profile removed, a server renamed). */
const FORGET_MS = 24 * 60 * 60_000;
const FILE = 'outages.json';

const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** What was kept for a UPS, if it makes sense: a broken or old file is a fresh start, never an error at every read. */
function keptOf(v: unknown): Kept | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const k = v as Record<string, unknown>;
  const outages = (Array.isArray(k.outages) ? k.outages : [])
    .filter((x): x is Outage => !!x && typeof x === 'object' && isTime((x as Outage).from) && ((x as Outage).to === undefined || isTime((x as Outage).to)))
    .map((x) => ({ from: x.from, ...(x.to !== undefined ? { to: x.to } : {}) }))
    .slice(0, MAX_OUTAGES);
  const since = isTime(k.since) && outages.some((x) => x.from === k.since && x.to === undefined) ? k.since : undefined;
  return { ...(since !== undefined ? { since } : {}), ...(since !== undefined && isTime(k.seen) ? { seen: k.seen } : {}), outages };
}

function loadKept(dir: string): Record<string, Kept> {
  if (!dir) return {};
  try {
    const v = JSON.parse(readFileSync(join(dir, FILE), 'utf8')) as unknown;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const out: Record<string, Kept> = {};
    for (const [key, k] of Object.entries(v)) {
      const ok = keptOf(k);
      if (ok) out[key] = ok;
    }
    return out;
  } catch {
    return {};
  }
}

function saveKept(dir: string, key: string, kept: Kept): void {
  if (!dir) return;
  try {
    mkdirSync(dir, { recursive: true });
    const all = loadKept(dir);
    all[key] = kept;
    const tmp = join(dir, `${FILE}.${process.pid}.tmp`);
    writeFileSync(tmp, JSON.stringify(all));
    renameSync(tmp, join(dir, FILE));
  } catch {
    /* the cuts are a nicety: the state still shows */
  }
}

export interface ReadDeps {
  now: number;
  dataDir: string;
  profile?: string;
  timeoutMs: number;
  /** How often it is read: a cut is closed at its last read on battery after a gap of three. */
  intervalMs?: number;
  signal?: AbortSignal;
}

/** Rounded as shown: whole volts, watts and percents; the time left to the minute (to the second under two). */
function shownFigures(s: UpsState): UpsState {
  const r = (n: number | undefined, step = 1) => (n === undefined ? undefined : Math.round(n / step) * step);
  const out = { ...s, load: r(s.load), charge: r(s.charge), watts: r(s.watts), inputV: r(s.inputV), outputV: r(s.outputV), runtimeS: s.runtimeS !== undefined && s.runtimeS >= 120 ? r(s.runtimeS, 60) : s.runtimeS };
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v !== undefined)) as unknown as UpsState;
}

/** The history with this read: a new sample only when the load or the charge changed; the hour, and the sample before it. */
function withSample(history: Sample[], now: number, s: UpsState): Sample[] {
  const start = now - HISTORY_MS;
  let h = history;
  const first = h.findIndex((x) => x.t > start);
  const keepFrom = first === -1 ? h.length - 1 : first - 1;
  if (keepFrom > 0) h = h.slice(keepFrom);
  const last = h.at(-1);
  if (last && last.load === s.load && last.charge === s.charge) return h;
  return [...h, { t: now, ...(s.load !== undefined ? { load: s.load } : {}), ...(s.charge !== undefined ? { charge: s.charge } : {}) }].slice(-MAX_SAMPLES);
}

/** The address asked, from the options. */
export function addressOf(o: Pick<SourceOptions, 'protocol' | 'host' | 'port'>): { host: string; port: number } {
  return { host: o.host.trim() || 'localhost', port: o.port || (o.protocol === 'apcupsd' ? APCUPSD_PORT : NUT_PORT) };
}

/** Reads the UPS, and keeps its history and its power cuts. */
export async function readUps(o: SourceOptions, d: ReadDeps): Promise<UpsData> {
  const { host, port } = addressOf(o);
  const ask = { host, port, timeoutMs: Math.min(d.timeoutMs, 10_000), ...(d.signal ? { signal: d.signal } : {}) };
  let state: UpsState;
  let served: NutUps[] = [];
  let onBatteryS: number | undefined;
  if (o.protocol === 'apcupsd') {
    const f = await readApcupsd(ask);
    state = fromApcupsd(f);
    const ton = Number(/\d+/.exec(f.TONBATT ?? '')?.[0]);
    if (state.onBattery && ton > 0) onBatteryS = ton;
  } else {
    try {
      const r = await readNut(ask, o.ups);
      served = r.list;
      state = fromNut(r.ups.name, r.vars);
    } catch (err) {
      // upsd is there but has lost the UPS: say so, rather than nothing.
      if (!(err instanceof NutError) || !['DATA-STALE', 'DRIVER-NOT-CONNECTED'].includes(err.code)) throw err;
      state = { ...fromNut(o.ups.trim() || '', {}), lost: true };
    }
  }
  state = shownFigures(state);
  const key = `${d.profile ?? ''}|${o.protocol}|${host}|${port}|${o.ups.trim()}`;
  for (const [k, v] of memory) if (d.now - v.readAt > FORGET_MS) memory.delete(k);
  let m = memory.get(key);
  if (!m) memory.set(key, (m = { history: [], readAt: d.now }));
  m.readAt = d.now;
  m.kept ??= loadKept(d.dataDir)[key] ?? { outages: [] };
  const kept = m.kept;
  // Out of contact the server forgets the model too: the last one known still names it.
  if (state.model) m.model = state.model;
  else if (m.model) state = { ...state, model: m.model };
  // A cut begins and ends (while out of contact, nothing is known: as it was).
  if (!state.lost) {
    // A self-test or a calibration runs on battery on purpose: not a cut (unless one was going on).
    const out = state.onBattery && (!state.testing || kept.since !== undefined);
    if (out && kept.since === undefined) {
      // A cut is believed at the second read on battery in a row: a self-test the server didn't flag lasts seconds.
      if (m.firstOnBattery === undefined) m.firstOnBattery = d.now - (onBatteryS ?? 0) * 1000;
      else {
        const from = m.firstOnBattery;
        delete m.firstOnBattery;
        kept.since = from;
        kept.seen = d.now;
        kept.outages = [{ from }, ...kept.outages].slice(0, MAX_OUTAGES);
        saveKept(d.dataDir, key, kept);
        m.savedAt = d.now;
      }
    } else if (out) {
      kept.seen = d.now;
      if (d.now - (m.savedAt ?? 0) >= 60_000) {
        saveKept(d.dataDir, key, kept);
        m.savedAt = d.now;
      }
    } else {
      delete m.firstOnBattery;
      if (kept.since !== undefined) {
        const open = kept.outages.find((x) => x.from === kept.since);
        // Not read for a while (Kiosko stopped, the screens asleep): it ended after its last read on battery, not now.
        const gap = Math.max(60_000, 3 * (d.intervalMs ?? 15_000));
        if (open) open.to = kept.seen !== undefined && d.now - kept.seen > gap ? kept.seen : d.now;
        delete kept.since;
        delete kept.seen;
        saveKept(d.dataDir, key, kept);
      }
    }
    if (state.overload) m.overloadSince ??= d.now;
    else delete m.overloadSince;
    m.history = withSample(m.history, d.now, state);
  }
  return {
    ...state,
    protocol: o.protocol,
    served,
    ...(kept.since !== undefined ? { since: kept.since } : {}),
    ...(m.overloadSince !== undefined ? { overloadSince: m.overloadSince } : {}),
    outages: kept.outages.map((x) => ({ ...x })),
    history: m.history,
  };
}

/** Forgets what was kept in memory (tests). */
export const forget = () => memory.clear();
/** How many UPSs are remembered (tests). */
export const remembered = () => memory.size;

/**
 * Which UPS, for the alerts' ids: Kiosko keeps one list of alerts for all
 * the source's profiles, so two UPSs must not share an id. At most 64
 * characters (an id is at most 120): a long one is cut and keeps a hash of
 * the whole.
 */
export function upsKey(o: Pick<SourceOptions, 'protocol' | 'host' | 'port' | 'ups'>): string {
  const { host, port } = addressOf(o);
  const key = [host, port, o.ups.trim()].filter(Boolean).join('-').replace(/[^\w.-]+/g, '-');
  if (key.length <= 64) return key;
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193);
  return `${key.slice(0, 55)}-${(h >>> 0).toString(16).padStart(8, '0')}`;
}

/** The alerts of a UPS: on battery (or low), overloaded, the battery to replace, and the power back. */
export function upsAlerts(data: UpsData | undefined, now: number, key = ''): Alert[] {
  if (!data || data.lost) return [];
  const at = key ? `@${key}` : '';
  const out: Alert[] = [];
  if (data.onBattery && data.since !== undefined) {
    const low = data.lowBattery || data.shuttingDown;
    const text = data.charge !== undefined && data.runtimeS !== undefined
      ? each((lang) => fill(pick(A.cutText, lang), { charge: String(Math.round(data.charge!)), time: lengthIn(data.runtimeS!, lang) }))
      : undefined;
    // A new id when it turns low: seen while on battery, it still comes back then.
    out.push({
      id: `${low ? 'low' : 'battery'}-${data.since}${at}`,
      level: low ? 'critical' : 'warn',
      title: low ? A.low : A.cut,
      // The time left, when known, says more than "soon".
      ...(text ? { text } : low ? { text: A.lowText } : {}),
      icon: low ? 'octagon-alert' : 'zap',
      sound: 'chime',
    });
  } else {
    const last = data.outages[0];
    if (last?.to !== undefined && now - last.to < BACK_MS) {
      out.push({ id: `back-${last.to}${at}`, level: 'info', title: A.back, text: each((lang) => fill(pick(A.backText, lang), { length: lengthIn((last.to! - last.from) / 1000, lang) })), icon: 'zap', expiresAt: last.to + BACK_MS });
    }
  }
  if (data.overload && data.overloadSince !== undefined) out.push({ id: `overload-${data.overloadSince}${at}`, level: 'warn', title: A.overload, text: A.overloadText, icon: 'activity' });
  if (data.replaceBattery) out.push({ id: `replace-battery${at}`, level: 'info', title: A.replace, ...(data.model ? { text: data.model } : {}), icon: 'triangle-alert' });
  return out;
}

export const stateSource = defineSource({
  id: 'state',
  name: L('UPS', 'SAI', 'USV', 'UPS', 'UPS'),
  description: L(
    'A UPS, from NUT (upsd) or apcupsd, on this computer or another: on mains or on battery, charge, time left, load. Asked every 15 s while a widget shows it. One profile per UPS. Its alerts say when the power goes, when the battery runs low and when the power is back; turn on “Watch for alerts without a widget” to have them with no widget on any page.',
    'Un SAI, desde NUT (upsd) o apcupsd, en este equipo o en otro: con red o con batería, carga, autonomía, consumo. Se pregunta cada 15 s mientras un widget lo muestra. Un perfil por SAI. Sus avisos dicen cuándo se va la luz, cuándo se acaba la batería y cuándo vuelve la luz; enciende «Vigilar avisos sin widget» para tenerlos sin ningún widget en ninguna página.',
    'Eine USV, über NUT (upsd) oder apcupsd, auf diesem oder einem anderen Rechner: Netz- oder Batteriebetrieb, Ladung, Restlaufzeit, Last. Alle 15 s abgefragt, solange ein Widget sie zeigt. Ein Profil pro USV. Ihre Meldungen sagen, wann der Strom ausfällt, der Akku zur Neige geht und der Strom zurück ist; schalte „Ohne Widget auf Alarme achten“ ein, um sie ohne Widget auf einer Seite zu bekommen.',
    '一台 UPS，来自 NUT（upsd）或 apcupsd，本机或其他电脑：市电或电池供电、电量、剩余时间、负载。有小组件显示时每 15 秒询问一次。每台 UPS 一个配置。停电、电量将尽和恢复供电时会发出提醒；打开“无需小组件也监看警报”，即使没有任何页面放置小组件也能收到。',
    '一台 UPS，來自 NUT（upsd）或 apcupsd，本機或其他電腦：市電或電池供電、電量、剩餘時間、負載。有小工具顯示時每 15 秒詢問一次。每台 UPS 一個設定檔。停電、電量將盡和恢復供電時會發出提醒；開啟「無需小工具也監看警報」，即使沒有任何頁面放置小工具也能收到。',
  ),
  profiles: true,
  background: true,
  options: sourceOptions,
  intervalMs: 15_000,
  minIntervalMs: 5_000,
  timeoutMs: 10_000,
  read: (ctx) => readUps(ctx.options, { now: ctx.now, dataDir: ctx.dataDir, ...(ctx.profile ? { profile: ctx.profile } : {}), timeoutMs: ctx.timeoutMs, intervalMs: ctx.intervalMs, signal: ctx.signal }),
  alerts: ({ data, now, options }) => upsAlerts(data, now, upsKey(options)),
  demo: ({ now }) => demoState(now),
  choices: {
    ups: (d) => d.served.map((u) => ({ value: u.name, label: u.description ? `${u.name} · ${u.description}` : u.name })),
  },
});

/** The UPS a widget reads, if it has been read. */
export const upsOf = (sources: Record<string, unknown>) => sources[STATE] as UpsData | undefined;
