import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { createStream } from 'rotating-file-stream';

interface Options {
  file: string;
  size: string;
  maxFiles: number;
  maxSize: string;
}

export default async function createRotatingFileTransport(options: Options) {
  const file = resolve(options.file);
  const directory = dirname(file);
  const name = basename(file);
  const extension = extname(name);
  const stem = name.slice(0, name.length - extension.length);
  const history = join(directory, `${name}.history`);
  await mkdir(directory, { recursive: true });

  // Include the earlier numbered files in retention without renaming them.
  let existing = '';
  try {
    existing = await readFile(history, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  const known = new Set(existing.split('\n').filter(Boolean));
  const escaped = stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedExtension = extension.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const archived = new RegExp(`^${escaped}\\.(?:\\d+|\\d{4}-\\d{2}-\\d{2}_\\d{2}-\\d{2}-\\d{2}\\.\\d+)${escapedExtension}$`);
  let changed = false;
  for (const entry of await readdir(directory)) {
    const path = join(directory, entry);
    if (archived.test(entry) && !known.has(path)) {
      known.add(path);
      changed = true;
    }
  }
  if (changed) await writeFile(history, `${[...known].join('\n')}\n`);

  return createStream(args => {
    if (!args) return name;
    const timestamp = args.time.toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
    return `${stem}.${timestamp}.${args.index}${extension}`;
  }, {
    path: directory,
    history,
    size: options.size,
    maxFiles: options.maxFiles,
    maxSize: options.maxSize,
  });
}
