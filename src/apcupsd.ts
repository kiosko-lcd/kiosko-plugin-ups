/**
 * apcupsd's network information server (NIS, TCP port 3551), what
 * `apcaccess` reads: the command `status`, sent as a record (two bytes of
 * length, big-endian, then the text), and the answer, records of one line
 * each (`STATUS   : ONLINE`) ending with an empty record.
 */
import { connect } from 'node:net';
import type { Ask } from './nut.ts';

export const APCUPSD_PORT = 3551;
const MAX_BYTES = 64 * 1024;

/** A request record: the length, then the text. */
export function record(text: string): Buffer {
  const body = Buffer.from(text, 'latin1');
  const head = Buffer.alloc(2);
  head.writeUInt16BE(body.length);
  return Buffer.concat([head, body]);
}

/**
 * The records in `buf`, as text, and whether the empty one that ends the
 * answer has come (`rest`: the bytes of a record not complete yet).
 */
export function records(buf: Buffer): { lines: string[]; end: boolean; rest: Buffer } {
  const lines: string[] = [];
  let i = 0;
  while (i + 2 <= buf.length) {
    const n = buf.readUInt16BE(i);
    if (n === 0) return { lines, end: true, rest: Buffer.alloc(0) };
    if (i + 2 + n > buf.length) break;
    lines.push(buf.subarray(i + 2, i + 2 + n).toString('latin1'));
    i += 2 + n;
  }
  return { lines, end: false, rest: buf.subarray(i) };
}

/** `KEY      : value` lines to a map (the key as apcupsd writes it, the value trimmed). */
export function parseStatus(lines: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of lines.flatMap((l) => l.split('\n'))) {
    const m = /^([A-Z0-9 ]+?)\s*:\s?(.*)$/.exec(line);
    if (m) out[m[1]!.trim()] = m[2]!.trim();
  }
  return out;
}

/** apcupsd's status, from its NIS. */
export function readApcupsd(o: Ask): Promise<Record<string, string>> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: o.host, port: o.port });
    let buf: Buffer = Buffer.alloc(0);
    const lines: string[] = [];
    let bytes = 0;
    let finished = false;
    const finish = (err?: Error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', onAbort);
      socket.destroy();
      if (err) reject(err);
      else {
        const f = parseStatus(lines);
        // A connection cut halfway (or something else on the port): without STATUS nothing is known, not "on mains".
        if (f.STATUS === undefined) reject(new Error(`${o.host}:${o.port}: apcupsd's answer has no STATUS (cut short?)`));
        else resolve(f);
      }
    };
    const timer = setTimeout(() => finish(new Error(`no answer from ${o.host}:${o.port} in ${Math.round(o.timeoutMs / 1000)} s`)), o.timeoutMs);
    const onAbort = () => finish(new Error('aborted'));
    o.signal?.addEventListener('abort', onAbort);
    if (o.signal?.aborted) return finish(new Error('aborted'));
    socket.on('connect', () => socket.write(record('status')));
    socket.on('data', (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > MAX_BYTES) return finish(new Error(`apcupsd sent more than ${MAX_BYTES >> 10} KB`));
      const r = records(Buffer.concat([buf, chunk]));
      lines.push(...r.lines);
      buf = r.rest;
      if (r.end) finish();
    });
    socket.on('error', (err) => finish(err));
    // Closed before the empty record that ends the answer: only what came, and only if it says the state.
    socket.on('close', () => finish(lines.length ? undefined : new Error(`${o.host}:${o.port} closed the connection`)));
  });
}
