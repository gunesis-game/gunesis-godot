import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { availableParallelism, totalmem } from 'node:os';
import { join } from 'node:path';
import type { BuildPlace } from '../config/gunesis/build-place.ts';
import type { FileTree } from '../config/gunesis/file-tree.ts';
import { JsonFile } from '../config/gunesis/json-file.ts';
import { ContentKey } from './content-key.ts';
import type { GodotProgram } from './godot-program.ts';
import { ModuleCode } from './module-code.ts';

/**
 * Makes programs from Godot's source, the C++ modules and the core. Godot's own build compiles only what a change can
 * reach. It is not even started for a program that was made from exactly the same before.
 */
export class GodotBuilder {
  readonly #tree: FileTree;
  readonly #script = join(import.meta.dirname, 'build_godot.py');
  /** Leaves a processor for the person at this PC. Compiling a large part of Godot can need 2 GB. */
  readonly #atOnce = Math.max(1, Math.min(14, availableParallelism() - 1, Math.floor(totalmem() / 2 ** 31)));
  /**
   * The first three name the system and the compiler. The next three would each need further downloads. What is compiled
   * stays beside its source, because a further folder would make some names too long for the compiler's programs.
   */
  readonly #options = [
    'platform=windows', 'arch=x86_64', 'use_mingw=yes', 'd3d12=no', 'angle=no', 'accesskit=no',
    'scu_build=yes', 'redirect_build_objects=no', 'progress=no', 'rcflags=--use-temp-file',
  ];

  constructor(tree: FileTree) {
    this.#tree = tree;
  }

  async build(place: BuildPlace, core: string, programs: readonly GodotProgram[]): Promise<void> {
    const source = await place.joined('@gunesis-game/godot'), compiler = join(await place.joined('@gunesis-game/gcc'), 'ucrt64/bin'), python = join(await place.joined('@gunesis-game/python'), 'python.exe');
    const code = new ModuleCode(this.#tree, join(place.workspace, 'code'), new JsonFile(join(place.workspace, 'code.json'), { files: {} }));
    const files = await code.update(place.files, core), key = await new ContentKey(join(place.workspace, 'content-key')).read();
    await this.#check(files, source);
    // Godot's build refuses a folder that is not there.
    await mkdir(code.modules, { recursive: true });
    const tools = await Promise.all(['godot', 'gcc', 'python'].map(async (tool) => JSON.parse(await readFile(join(place.package(`@gunesis-game/${tool}`), 'package.json'), 'utf8')).version));
    const from = createHash('sha256').update(JSON.stringify([tools, this.#options, await this.#tree.hash(this.#script), Object.entries(files).sort()])).digest('hex');
    const temporary = join(place.workspace, 'temporary'), record = new JsonFile<Record<string, string>>(join(place.workspace, 'made.json'), {});
    await this.#tree.empty(temporary);
    // One after the other, because both write into the folder with the source.
    for (const { name, target, options, locked } of programs) {
      const made = join(source, 'bin', `godot.windows.${target}.x86_64.exe`), hash = createHash('sha256').update(JSON.stringify([from, target, options, locked && key])).digest('hex');
      const known = await record.read();
      if (known[name] !== hash || !(await this.#tree.list(join(source, 'bin'))).includes(`godot.windows.${target}.x86_64.exe`)) {
        const began = Date.now();
        place.log(`Building ${name}`);
        // Godot's build can overlook a change after which a compiled file has the same size. Without the program it cannot.
        await record.write({ ...known, [name]: '' });
        await this.#tree.remove(made);
        await place.run(python, ['-B', '-s', this.#script, `-j${this.#atOnce}`, ...this.#options, `target=${target}`, `custom_modules=${code.modules}`, ...options], {
          folder: source,
          environment: {
            PATH: compiler, TEMP: temporary, TMP: temporary, PROCESSOR_ARCHITECTURE: 'AMD64', PYTHONDONTWRITEBYTECODE: '1', PYTHONNOUSERSITE: '1',
            ...(locked && { SCRIPT_AES256_ENCRYPTION_KEY: key }),
          },
        });
        await record.write({ ...known, [name]: hash });
        place.log(`Built ${name} in ${Math.round((Date.now() - began) / 1000)} s`);
      }
      await mkdir(place.candidate, { recursive: true });
      await copyFile(made, join(place.candidate, name));
    }
  }

  /** Both have a folder `core`, and a module includes files from both. */
  async #check(files: Readonly<Record<string, string>>, source: string): Promise<void> {
    const own = new Set((await this.#tree.list(join(source, 'core'))).map((path) => `core/${path}`));
    const both = Object.keys(files).filter((path) => own.has(path));
    if (both.length > 0) throw new Error(`gunesis-core and Godot both have a file ${both.join(' and ')}, so a module could get the wrong one. Give the one of gunesis-core another name`);
  }
}
