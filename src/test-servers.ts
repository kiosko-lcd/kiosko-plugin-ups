/**
 * For the tests: a fake upsd and a fake apcupsd network server on
 * 127.0.0.1, answering with what was recorded from the real ones
 * (`src/fixtures`), and remembering what they were asked.
 */
import { readFileSync } from 'node:fs';
import { createServer, type AddressInfo, type Socket } from 'node:net';

export const fixture = (name: string): Buffer => readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
export const text = (name: string): string => fixture(name).toString('utf8');

export interface Fake {
  port: number;
  /** What it was asked, in order. */
  asked: string[];
  /** How many connections it took. */
  connections: number;
  close(): Promise<void>;
}

async function serve(onSocket: (sock: Socket, fake: Fake) => void): Promise<Fake> {
  const sockets = new Set<Socket>();
  const fake: Fake = { port: 0, asked: [], connections: 0, close: async () => {} };
  const server = createServer((sock) => {
    fake.connections++;
    sockets.add(sock);
    sock.on('close', () => sockets.delete(sock));
    sock.on('error', () => {});
    onSocket(sock, fake);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  fake.port = (server.address() as AddressInfo).port;
  fake.close = () =>
    new Promise<void>((resolve) => {
      for (const s of sockets) s.destroy();
      server.close(() => resolve());
    });
  return fake;
}

/** Writes `data` a few bytes at a time, as a slow network would. */
function trickle(sock: Socket, data: Buffer, size: number): void {
  let i = 0;
  const step = () => {
    if (sock.destroyed || i >= data.length) return;
    sock.write(data.subarray(i, (i += size)));
    setTimeout(step, 1);
  };
  step();
}

/**
 * A fake upsd: each line it is sent is answered with `answer(line)` (the
 * text of a recorded answer); LOGOUT with `OK Goodbye`; anything else with
 * `ERR UNKNOWN-COMMAND`, as upsd does. `trickle`: in pieces of that many
 * bytes. `silent`: never answers.
 */
export function fakeUpsd(answer: (line: string) => string | undefined, o: { trickle?: number; silent?: boolean } = {}): Promise<Fake> {
  return serve((sock, fake) => {
    let buf = '';
    sock.setEncoding('utf8');
    sock.on('data', (chunk: string) => {
      buf += chunk;
      for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        fake.asked.push(line);
        if (o.silent) continue;
        if (line === 'LOGOUT') {
          sock.end('OK Goodbye\n');
          return;
        }
        const a = Buffer.from(answer(line) ?? 'ERR UNKNOWN-COMMAND\n', 'utf8');
        if (o.trickle) trickle(sock, a, o.trickle);
        else sock.write(a);
      }
    });
  });
}

/** A fake upsd serving one UPS, `dummy`, with the variables recorded in `vars` (a fixture's name). */
export function upsdWith(vars: string, o: { trickle?: number } = {}): Promise<Fake> {
  return fakeUpsd((line) => {
    if (line === 'LIST UPS') return text('nut-list-ups.txt');
    if (line === 'LIST VAR dummy') return text(vars);
    if (line.startsWith('LIST VAR ')) return text('nut-unknown-ups.txt');
    return undefined;
  }, o);
}

/**
 * A fake apcupsd network server: to the record `status` it answers with a
 * recorded answer (a fixture's name, or a function choosing one per
 * question), in two pieces cut inside a record.
 */
export function fakeNis(answer: string | (() => string)): Promise<Fake> {
  return serve((sock, fake) => {
    let buf = Buffer.alloc(0);
    sock.on('data', (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 2 && buf.length >= 2 + buf.readUInt16BE(0)) {
        const n = buf.readUInt16BE(0);
        const asked = buf.subarray(2, 2 + n).toString('latin1');
        buf = buf.subarray(2 + n);
        fake.asked.push(asked);
        if (asked !== 'status') continue;
        const data = fixture(typeof answer === 'string' ? answer : answer());
        const cut = 101;
        sock.write(data.subarray(0, cut));
        setTimeout(() => sock.writable && sock.write(data.subarray(cut)), 5);
      }
    });
  });
}
