/** The plugin's words, in its five languages. */
import { L, pick } from './i18n.ts';

export const W = {
  onMains: L('On mains', 'Con red', 'Netzbetrieb', '市电供电', '市電供電'),
  charging: L('Charging', 'Cargando', 'Lädt', '正在充电', '正在充電'),
  onBattery: L('On battery', 'Con batería', 'Batteriebetrieb', '电池供电', '電池供電'),
  testing: L('Testing its battery', 'Probando la batería', 'Akkutest', '正在测试电池', '正在測試電池'),
  lowBattery: L('Battery low', 'Batería baja', 'Akku schwach', '电量低', '電量低'),
  shuttingDown: L('Shutting down', 'Apagando', 'Fährt herunter', '正在关机', '正在關機'),
  noContact: L('No contact', 'Sin contacto', 'Keine Verbindung', '无法联系', '無法聯絡'),
  noContactLine: L('The server has lost the UPS', 'El servidor ha perdido el SAI', 'Der Server hat die USV verloren', '服务器与 UPS 失去联系', '伺服器與 UPS 失去聯絡'),
  unprotected: L('Unprotected', 'Sin protección', 'Ungeschützt', '未受保护', '未受保護'),
  replace: L('Replace the battery', 'Cambia la batería', 'Akku tauschen', '请更换电池', '請更換電池'),
  overload: L('Overload', 'Sobrecarga', 'Überlast', '过载', '過載'),
  left: L('{time} left', 'quedan {time}', 'noch {time}', '剩余 {time}', '剩餘 {time}'),
  ofBattery: L('{time} of battery', '{time} de batería', '{time} Akku', '电池可用 {time}', '電池可用 {time}'),
  onBatterySince: L('On battery since {time}', 'Con batería desde las {time}', 'Batteriebetrieb seit {time}', '自 {time} 起电池供电', '自 {time} 起電池供電'),
  since: L('since {time}', 'desde las {time}', 'seit {time}', '自 {time} 起', '自 {time} 起'),
  load: L('Load', 'Carga', 'Last', '负载', '負載'),
  loadOf: L('load {pct}', 'carga {pct}', 'Last {pct}', '负载 {pct}', '負載 {pct}'),
  input: L('Input {v} V', 'Entrada {v} V', 'Eingang {v} V', '输入 {v} V', '輸入 {v} V'),
  lastCut: L('Last cut {when}, {length}', 'Último corte {when}, {length}', 'Letzter Ausfall {when}, {length}', '上次停电 {when}，{length}', '上次停電 {when}，{length}'),
  noCuts: L('No power cuts seen', 'Ningún corte visto', 'Kein Ausfall gesehen', '未见停电', '未見停電'),
  ups: L('UPS', 'SAI', 'USV', 'UPS', 'UPS'),
};

/** The alerts' words. */
export const A = {
  // Short: on a bar the title is painted as big as it fits.
  cut: L('Power cut', 'Corte de luz', 'Stromausfall', '停电', '停電'),
  // The time left first: it is what matters, and what stays when the line is cut. No break before %.
  cutText: L('{time} left on battery · {charge}%', 'Quedan {time} de batería · {charge}\u00a0%', 'Noch {time} Akku · {charge}\u00a0%', '电池剩余 {time} · {charge}%', '電池剩餘 {time} · {charge}%'),
  low: L('UPS battery low', 'Batería del SAI baja', 'USV-Akku schwach', 'UPS 电量低', 'UPS 電量低'),
  lowText: L('It will shut down soon', 'Se apagará pronto', 'Sie schaltet bald ab', '即将关机', '即將關機'),
  back: L('Power is back', 'Ha vuelto la luz', 'Strom ist zurück', '已恢复供电', '已恢復供電'),
  backText: L('Out for {length}', 'Sin luz {length}', '{length} ohne Strom', '停电 {length}', '停電 {length}'),
  overload: L('UPS overloaded', 'SAI sobrecargado', 'USV überlastet', 'UPS 过载', 'UPS 過載'),
  overloadText: L('More load than it can carry', 'Más carga de la que aguanta', 'Mehr Last, als sie tragen kann', '负载超过其承受能力', '負載超過其承受能力'),
  replace: L('Replace the UPS battery', 'Cambia la batería del SAI', 'USV-Akku tauschen', '请更换 UPS 电池', '請更換 UPS 電池'),
};

const UNITS: Record<string, { s: string; min: string; h: string }> = {
  en: { s: '{n} s', min: '{n} min', h: '{n} h' },
  es: { s: '{n} s', min: '{n} min', h: '{n} h' },
  de: { s: '{n} s', min: '{n} Min.', h: '{n} Std.' },
  'zh-Hans': { s: '{n} 秒', min: '{n} 分钟', h: '{n} 小时' },
  'zh-Hant': { s: '{n} 秒', min: '{n} 分鐘', h: '{n} 小時' },
};

/**
 * A length of time in a language, for alerts (painted in the screen's
 * language, without the screen's formatters): `45 s`, `14 min`,
 * `1 h 05 min`. No-break spaces, so it never wraps inside.
 */
export function lengthIn(seconds: number, lang: string): string {
  const u = UNITS[lang] ?? UNITS.en!;
  const s = Math.max(0, Math.round(seconds));
  const f = (t: string, n: number | string) => t.replace('{n}', String(n)).replace(/ /g, ' ');
  if (s < 60) return f(u.s, s);
  const min = Math.round(s / 60);
  if (min < 60) return f(u.min, min);
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${f(u.h, h)} ${f(u.min, String(m).padStart(2, '0'))}` : f(u.h, h);
}

export { pick };
