/**
 * The UPS on the panel: from NUT (upsd, port 3493) or apcupsd (its network
 * server, port 3551), on this computer or another. On mains or on battery,
 * charge, time left, load; an alert over every screen when the power goes,
 * when the battery runs low, and when it is back.
 */
import { definePlugin } from '@kiosko/sdk';
import { L, LANGUAGES } from './i18n.ts';
import { power } from './power.ts';
import { stateSource } from './source.ts';
import { status } from './ups-status.ts';
import { VERSION } from './version.ts';

export { power } from './power.ts';
export { stateSource } from './source.ts';
export { status } from './ups-status.ts';

export default definePlugin({
  id: 'ups',
  name: L('UPS', 'SAI', 'USV', 'UPS 不间断电源', 'UPS 不斷電系統'),
  version: VERSION,
  description: L(
    'Your UPS on the panel, from NUT or apcupsd: on mains or on battery, charge, time left and load, and an alert over every screen when the power goes, when the battery runs low and when it is back.',
    'Tu SAI en el panel, desde NUT o apcupsd: con red o con batería, carga, autonomía y consumo, y un aviso en todas las pantallas cuando se va la luz, cuando se acaba la batería y cuando vuelve.',
    'Deine USV auf dem Panel, über NUT oder apcupsd: Netz- oder Batteriebetrieb, Ladung, Restlaufzeit und Last, und eine Meldung auf allen Bildschirmen, wenn der Strom ausfällt, der Akku zur Neige geht und wenn er zurück ist.',
    '在面板上显示 UPS，数据来自 NUT 或 apcupsd：市电或电池供电、电量、剩余时间和负载；停电、电量将尽和恢复供电时在所有屏幕上发出提醒。',
    '在面板上顯示 UPS，資料來自 NUT 或 apcupsd：市電或電池供電、電量、剩餘時間和負載；停電、電量將盡和恢復供電時在所有螢幕上發出提醒。',
  ),
  author: 'Loksly',
  license: 'MIT',
  homepage: 'https://github.com/kiosko-lcd/kiosko-plugin-ups#readme',
  repository: 'https://github.com/kiosko-lcd/kiosko-plugin-ups',
  icon: 'battery-charging',
  sdk: '^0.2.12',
  platforms: ['linux', 'darwin', 'win32'],
  languages: LANGUAGES,
  // The server the user names (upsd or apcupsd, often localhost): nothing else.
  permissions: { network: ['user'] },
  requires: ['alerts'],
  resources: {
    // Measured: 18 MB with the sample, both widgets, and no growth over two simulated hours (kiosko plugins check --resources).
    memoryMb: 30,
    cpu: 'low',
  },
  sources: [stateSource],
  widgets: [status, power],
});
