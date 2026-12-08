/**
 * What a UPS says, the same from NUT and from apcupsd: on mains or on
 * battery, the battery's charge and how long it lasts, the load, the
 * voltages, and what's wrong (battery low, to replace, overload, no
 * contact).
 */

export interface UpsState {
  /** Its name for the server (`dummy`, `office`). */
  name: string;
  /** Maker and model, as it says them. */
  model?: string;
  /** On mains power. */
  online: boolean;
  /** On battery: the power is out (or the UPS is testing its battery: see `testing`). */
  onBattery: boolean;
  /**
   * A self-test or a calibration under way (NUT's CAL and `ups.test.result`,
   * apcupsd's CAL, SELFTEST IP or a transfer for a self-test): on battery on
   * purpose, with the power there. Not a power cut.
   */
  testing: boolean;
  /** The battery is low: the UPS (or the server) will shut down soon. */
  lowBattery: boolean;
  /** The battery is charging. */
  charging: boolean;
  /** The battery should be replaced. */
  replaceBattery: boolean;
  /** More load than it can carry. */
  overload: boolean;
  /** Mains straight through, unprotected (bypass), or the output off. */
  unprotected: boolean;
  /** The server is shutting things down (NUT's forced shutdown, apcupsd's SHUTTING DOWN). */
  shuttingDown: boolean;
  /** The server has lost contact with the UPS: the rest is old or missing. */
  lost: boolean;
  /** 0–100. */
  charge?: number;
  /** Seconds left on battery, at the present load. */
  runtimeS?: number;
  /** 0–100, of what it can carry. */
  load?: number;
  /** Watts drawn now: measured, or its share of the nominal power. */
  watts?: number;
  /** Nominal real power, W. */
  nominalW?: number;
  inputV?: number;
  outputV?: number;
  /** What the UPS itself warns of, as it writes it (NUT's `ups.alarm`). */
  alarm?: string;
}

const num = (v: string | undefined): number | undefined => {
  if (v === undefined) return undefined;
  const m = /-?\d+(?:\.\d+)?/.exec(v);
  if (!m) return undefined;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : undefined;
};

const clamp100 = (n: number | undefined) => (n === undefined ? undefined : Math.max(0, Math.min(100, n)));

/** Watts: what it measures, or the load's share of its nominal power. */
function wattsOf(real: number | undefined, load: number | undefined, nominal: number | undefined): number | undefined {
  if (real !== undefined) return real;
  if (load !== undefined && nominal !== undefined && nominal > 0) return Math.round((load / 100) * nominal);
  return undefined;
}

const defined = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/**
 * From NUT's variables (`ups.status` is words: OL on line, OB on battery,
 * LB low battery, CHRG charging, RB replace battery, OVER overload, BYPASS,
 * OFF, FSD forced shutdown…).
 */
export function fromNut(name: string, vars: Record<string, string>): UpsState {
  const flags = new Set((vars['ups.status'] ?? '').split(/\s+/).filter(Boolean));
  const mfr = vars['device.mfr'] ?? vars['ups.mfr'];
  const model = vars['device.model'] ?? vars['ups.model'];
  const load = clamp100(num(vars['ups.load']));
  const nominalW = num(vars['ups.realpower.nominal']);
  const onBattery = flags.has('OB');
  return defined({
    name,
    model: [mfr, model].filter(Boolean).join(' ').trim() || undefined,
    online: flags.has('OL') && !onBattery,
    onBattery,
    testing: flags.has('CAL') || /in progress/i.test(vars['ups.test.result'] ?? ''),
    lowBattery: flags.has('LB'),
    charging: flags.has('CHRG'),
    replaceBattery: flags.has('RB'),
    overload: flags.has('OVER'),
    unprotected: flags.has('BYPASS') || flags.has('OFF'),
    shuttingDown: flags.has('FSD'),
    lost: flags.size === 0,
    charge: clamp100(num(vars['battery.charge'])),
    runtimeS: num(vars['battery.runtime']),
    load,
    watts: wattsOf(num(vars['ups.realpower']), load, nominalW),
    nominalW,
    inputV: num(vars['input.voltage']),
    outputV: num(vars['output.voltage']),
    alarm: vars['ups.alarm']?.trim() || undefined,
  });
}

/**
 * From apcupsd's status (`STATUS` is words too: ONLINE, ONBATT, LOWBATT,
 * REPLACEBATT, OVERLOAD, COMMLOST, SHUTTING DOWN, CAL, TRIM, BOOST, SLAVE…;
 * values carry their unit: `83.0 Percent`, `27.5 Minutes`).
 */
export function fromApcupsd(f: Record<string, string>): UpsState {
  const status = (f.STATUS ?? '').toUpperCase();
  const has = (w: string) => new RegExp(`(^|\\s)${w}(\\s|$)`).test(status);
  const load = clamp100(num(f.LOADPCT));
  const nominalW = num(f.NOMPOWER);
  const minutes = num(f.TIMELEFT);
  const onBattery = has('ONBATT') || (status.includes('SHUTTING DOWN') && (num(f.TONBATT) ?? 0) > 0);
  const lost = has('COMMLOST');
  // LASTXFER is the reason of the last transfer to battery: on battery for a self-test, it says so.
  const testing = has('CAL') || /^IP\b/i.test(f.SELFTEST ?? '') || (onBattery && /self[ -]?test/i.test(f.LASTXFER ?? ''));
  return defined({
    name: f.UPSNAME ?? '',
    model: f.MODEL || undefined,
    online: has('ONLINE') && !onBattery,
    onBattery,
    testing,
    lowBattery: has('LOWBATT') || status.includes('SHUTTING DOWN'),
    // apcupsd doesn't say "charging": on mains with the battery not full.
    charging: has('ONLINE') && (num(f.BCHARGE) ?? 100) < 99,
    replaceBattery: has('REPLACEBATT'),
    overload: has('OVERLOAD'),
    unprotected: false,
    shuttingDown: status.includes('SHUTTING DOWN'),
    lost,
    charge: lost ? undefined : clamp100(num(f.BCHARGE)),
    runtimeS: lost || minutes === undefined ? undefined : Math.round(minutes * 60),
    load: lost ? undefined : load,
    watts: lost ? undefined : wattsOf(undefined, load, nominalW),
    nominalW,
    inputV: lost ? undefined : num(f.LINEV),
    outputV: lost ? undefined : num(f.OUTPUTV),
  });
}

/** Whether anything needs saying: off mains (not for a test), low, to replace, overloaded, unprotected, out of contact. */
export const troubled = (s: UpsState) => (s.onBattery && !s.testing) || s.lowBattery || s.replaceBattery || s.overload || s.unprotected || s.shuttingDown || s.lost;
