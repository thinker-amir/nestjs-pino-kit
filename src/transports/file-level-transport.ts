import { Transform } from 'node:stream';
import { StringDecoder } from 'node:string_decoder';
import pino from 'pino';

export default function createFileLevelTransport() {
  const decoder = new StringDecoder('utf8');
  let pending = '';

  function format(line: string) {
    const entry = JSON.parse(line);
    entry.level = pino.levels.labels[entry.level] ?? entry.level;
    return `${JSON.stringify(entry)}\n`;
  }

  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      try {
        pending += decoder.write(chunk);
        const lines = pending.split('\n');
        pending = lines.pop()!;
        for (const line of lines) if (line) this.push(format(line));
        callback();
      } catch (error) {
        callback(error as Error);
      }
    },
    flush(callback) {
      try {
        pending += decoder.end();
        if (pending) this.push(format(pending));
        callback();
      } catch (error) {
        callback(error as Error);
      }
    },
  });
}
