/**
 * Network UPS Tools' network protocol: upsd on TCP port 3493, lines of
 * plain text (https://networkupstools.org/docs/developer-guide.chunked/net-protocol.html).
 * Only reading: `LIST UPS` (the UPSs upsd serves), `LIST VAR <ups>` (all of
 * one's variables) and `LOGOUT`. Reading needs no login: upsd lets read
 * whoever its `LISTEN` lets in.
 */
import { connect } from 'node:net';

export const NUT_PORT = 3493;
/** The most an answer may hold: a UPS has a few dozen variables. */
const MAX_BYTES = 256 * 1024;

/** An error upsd answered (`ERR UNKNOWN-UPS`, `ERR DATA-STALE`, `ERR DRIVER-NOT-CONNECTED`…). */
export class NutError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(`upsd: ${code}`);
    this.code = code;
  }
}

/** A line split in words; a quoted one (`"Test \"UPS\""`) is one word, unquoted and unescaped. */
export function words(line: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] === ' ') {
      i++;
      continue;
    }
    let w = '';
    if (line[i] === '"') {
      i++;
      while (i < line.length && line[i] !== '"') {
        if (line[i] === '\\' && i + 1 < line.length) i++;
        w += line[i++];
      }
      i++;
    } else {
      while (i < line.length && line[i] !== ' ') w += line[i++];
    }
    out.push(w);
  }
  return out;
}

export interface NutUps {
  name: string;
  description: string;
}

/** The lines of an answer; an `ERR` line throws. */
function linesOf(text: string): string[] {
  const lines = text.split(/\r?\n/).filter((l) => l !== '');
  const err = lines.find((l) => l.startsWith('ERR '));
  if (err) throw new NutError(err.slice(4).trim() || 'UNKNOWN');
  return lines;
}

/** `LIST UPS`'s answer: `UPS <name> "<description>"` between BEGIN and END. */
export function parseListUps(text: string): NutUps[] {
  return linesOf(text)
    .map(words)
    .filter((w) => w[0] === 'UPS' && w[1])
    .map((w) => ({ name: w[1]!, description: w[2] ?? '' }));
}

/** `LIST VAR <ups>`'s answer: `VAR <ups> <name> "<value>"` lines, as a map. */
export function parseListVar(text: string, ups: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const w of linesOf(text).map(words)) if (w[0] === 'VAR' && w[1] === ups && w[2]) vars[w[2]] = w[3] ?? '';
  return vars;
}

/** Whether an answer to `cmd` is complete: the END line of a list, or any other single line. */
function done(cmd: string, lines: string[]): boolean {
  const last = lines.at(-1);
  if (last === undefined) return false;
  if (last.startsWith('ERR ')) return true;
  if (cmd.startsWith('LIST ')) return last.startsWith('END LIST ');
  return true;
}

export interface Ask {
  host: string;
  port: number;
  timeoutMs: number;
  signal?: AbortSignal;
}

/**
 * One conversation with upsd: each command, then its whole answer, in
 * order; LOGOUT at the end. Resolves with the answers' texts.
 */
export function converse(o: Ask, commands: string[]): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const socket = connect({ host: o.host, port: o.port });
    const answers: string[] = [];
    let lines: string[] = [];
    let partial = '';
    let bytes = 0;
    let finished = false;
    const finish = (err?: Error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      o.signal?.removeEventListener('abort', onAbort);
      if (err) {
        socket.destroy();
        reject(err);
      } else {
        socket.end('LOGOUT\n');
        resolve(answers);
      }
    };
    const timer = setTimeout(() => finish(new Error(`no answer from ${o.host}:${o.port} in ${Math.round(o.timeoutMs / 1000)} s`)), o.timeoutMs);
    const onAbort = () => finish(new Error('aborted'));
    o.signal?.addEventListener('abort', onAbort);
    if (o.signal?.aborted) return finish(new Error('aborted'));
    const next = () => {
      const cmd = commands[answers.length];
      if (cmd === undefined) return finish();
      socket.write(`${cmd}\n`);
    };
    socket.setEncoding('utf8');
    socket.on('connect', next);
    socket.on('data', (chunk: string) => {
      // After the last answer only upsd's goodbye comes: not an answer to anything.
      if (finished) return;
      bytes += chunk.length;
      if (bytes > MAX_BYTES) return finish(new Error(`upsd sent more than ${MAX_BYTES >> 10} KB`));
      const parts = (partial + chunk).split('\n');
      partial = parts.pop() ?? '';
      for (const p of parts) {
        lines.push(p.replace(/\r$/, ''));
        const cmd = commands[answers.length]!;
        if (done(cmd, lines)) {
          answers.push(lines.join('\n'));
          lines = [];
          next();
          if (finished) return;
        }
      }
    });
    socket.on('error', (err) => finish(err));
    socket.on('close', () => finish(new Error(`${o.host}:${o.port} closed the connection`)));
  });
}

export interface NutRead {
  /** The UPSs upsd serves. */
  list: NutUps[];
  /** The one read. */
  ups: NutUps;
  vars: Record<string, string>;
}

/** The variables of one UPS (by name; empty: the first upsd lists). */
export async function readNut(o: Ask, ups: string): Promise<NutRead> {
  const want = ups.trim();
  // A NUT name is letters, digits and a few marks: nothing else goes into a command.
  if (want && !/^[\w.@:-]{1,64}$/.test(want)) throw new Error(`not a UPS name: ${JSON.stringify(want.slice(0, 64))}`);
  if (want) {
    // One round trip when the name is known.
    const [list, vars] = await converse(o, ['LIST UPS', `LIST VAR ${want}`]);
    const all = parseListUps(list!);
    return { list: all, ups: all.find((u) => u.name === want) ?? { name: want, description: '' }, vars: parseListVar(vars!, want) };
  }
  // The first UPS: its name known from the last read, one round trip too (two only the first time or if it changed).
  const server = `${o.host}:${o.port}`;
  const guess = firstUps.get(server);
  if (guess) {
    try {
      const [list, vars] = await converse(o, ['LIST UPS', `LIST VAR ${guess}`]);
      const all = parseListUps(list!);
      if (all[0]?.name === guess) return { list: all, ups: all[0], vars: parseListVar(vars!, guess) };
    } catch (err) {
      if (!(err instanceof NutError) || err.code !== 'UNKNOWN-UPS') throw err;
    }
    firstUps.delete(server);
  }
  const [list] = await converse(o, ['LIST UPS']);
  const all = parseListUps(list!);
  const first = all[0];
  if (!first) throw new Error('upsd serves no UPS');
  const [vars] = await converse(o, [`LIST VAR ${first.name}`]);
  firstUps.set(server, first.name);
  while (firstUps.size > 32) firstUps.delete(firstUps.keys().next().value!);
  return { list: all, ups: first, vars: parseListVar(vars!, first.name) };
}

/** By server: the name of its first UPS, as last read (for a profile with no UPS name). */
const firstUps = new Map<string, string>();
