import { createHash } from 'node:crypto';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { FileTree } from '../config/gunesis/file-tree.ts';
import type { JsonFile } from '../config/gunesis/json-file.ts';

/**
 * A folder with the C++ modules and the core's code beside them, for Godot's build. The build writes next to the code, so
 * it cannot use the app's files themselves. What the build has written stays, so that it does not have to do it again.
 */
export class ModuleCode {
  readonly #tree: FileTree;
  readonly #folder: string;
  /** Is made here, so that a program can say which code it was made from. Only games with the same one meet on a shard. */
  readonly #number = 'game_number.h';
  /** The hash of each file that was put there. */
  readonly #record: JsonFile<{ files: Record<string, string> }>;

  constructor(tree: FileTree, folder: string, record: JsonFile<{ files: Record<string, string> }>) {
    this.#tree = tree;
    this.#folder = folder;
    this.#record = record;
  }

  get modules(): string {
    return join(this.#folder, 'modules');
  }

  /** Takes over what changed. Returns the hash of each file, by its path. */
  async update(files: string, core: string): Promise<Record<string, string>> {
    const sources = new Map<string, string>(), wanted: Record<string, string> = {};
    for (const [from, name] of [[files, 'modules'], [core, 'core']] as const) {
      for (const { path, hash } of await this.#tree.describe(join(from, name))) {
        sources.set(`${name}/${path}`, join(from, name, path));
        wanted[`${name}/${path}`] = hash;
      }
    }
    const number = createHash('sha256').update(JSON.stringify(Object.entries(wanted).sort())).digest('hex').slice(0, 16);
    wanted[this.#number] = number;
    const { files: known } = await this.#record.read(), present = new Set(await this.#tree.list(this.#folder));
    const gone = Object.keys(known).filter((path) => wanted[path] === undefined);
    const changed = Object.keys(wanted).filter((path) => known[path] !== wanted[path] || !present.has(path));
    if (gone.length === 0 && changed.length === 0) return wanted;
    // If this stops half way, the next time starts from what is known for sure. What is gone stays in it until it is.
    await this.#record.write({ files: { ...known, ...Object.fromEntries(changed.map((path) => [path, ''])) } });
    for (const path of gone) await this.#tree.remove(join(this.#folder, path));
    for (const path of changed) {
      await mkdir(dirname(join(this.#folder, path)), { recursive: true });
      if (path === this.#number) await writeFile(join(this.#folder, path), `// Made by the app. Calculated from the code of the core and of all modules.\n#pragma once\n\n#define GAME_NUMBER 0x${number}ULL\n`);
      else await copyFile(sources.get(path)!, join(this.#folder, path));
    }
    await this.#record.write({ files: wanted });
    return wanted;
  }
}
