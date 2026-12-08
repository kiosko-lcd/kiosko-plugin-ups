/**
 * What the gallery shows: a made-up UPS on mains, its load over the last
 * hour, and a short power cut two days ago. `demoOnBattery` is the same
 * UPS a few minutes into a cut, for the pictures and the tests.
 */
import type { Sample, UpsData } from './source.ts';

/** A load that wanders a little: a computer, a router, a NAS. */
function history(now: number, base: number): Sample[] {
  return Array.from({ length: 240 }, (_, i) => {
    const t = now - (239 - i) * 15_000;
    const load = Math.round(base + 6 * Math.sin(i / 17) + 3 * Math.sin(i / 5.3) + (i > 150 && i < 190 ? 9 : 0));
    return { t, load, charge: 100 };
  });
}

export function demoState(now: number): UpsData {
  const day = 86_400_000;
  return {
    name: 'rack',
    model: 'Eaton 5E 1100i',
    online: true,
    onBattery: false,
    testing: false,
    lowBattery: false,
    charging: false,
    replaceBattery: false,
    overload: false,
    unprotected: false,
    shuttingDown: false,
    lost: false,
    charge: 100,
    runtimeS: 2460,
    load: 23,
    watts: 152,
    nominalW: 660,
    inputV: 231,
    outputV: 230,
    protocol: 'nut',
    served: [{ name: 'rack', description: 'Eaton 5E 1100i' }],
    outages: [{ from: now - 2 * day - 3 * 3_600_000, to: now - 2 * day - 3 * 3_600_000 + 4 * 60_000 + 20_000 }],
    history: history(now, 22),
  };
}

export function demoOnBattery(now: number): UpsData {
  const d = demoState(now);
  const since = now - 6 * 60_000;
  return {
    ...d,
    online: false,
    onBattery: true,
    charge: 64,
    runtimeS: 14 * 60,
    load: 31,
    watts: 205,
    inputV: 0,
    since,
    outages: [{ from: since }, ...d.outages],
    history: d.history.map((x) => (x.t >= since ? { ...x, load: 31, charge: Math.max(64, Math.round(100 - ((x.t - since) / 360_000) * 36)) } : x)),
  };
}
