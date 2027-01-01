import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { BuildPlace } from '../config/gunesis/build-place.ts';
import { CppCompiler } from '../config/gunesis/cpp-compiler.ts';
import type { CppProgram } from '../config/gunesis/cpp-program.ts';
import type { FileTree } from '../config/gunesis/file-tree.ts';

/**
 * Makes the add-on for Blender, and the tests of the rules. Both consist of the rules of all modules, which need nothing
 * of Godot. So what Blender says about a file is exactly what the game says.
 */
export class BlenderBuilder {
  readonly #tree: FileTree;
  readonly #compiler: CppCompiler;
  /** The folder in a release that has the add-on in it. */
  readonly #target: string;
  /** The library with the rules, in that folder. */
  readonly #library: string;
  readonly #tests: string;

  constructor(tree: FileTree, compiler: CppCompiler, target: string, library: string, tests: string) {
    this.#tree = tree;
    this.#compiler = compiler;
    this.#target = target;
    this.#library = library;
    this.#tests = tests;
  }

  async build(place: BuildPlace, core: string): Promise<void> {
    const files = await this.#tree.list(place.files), made = join(place.workspace, 'rules');
    const sources = (pattern: RegExp): string[] => files.filter((path) => pattern.test(path)).sort();
    const rules = [...sources(/^modules\/[^/]+\/rules\/[^/]+\.cpp$/), ...(await this.#tree.list(join(core, 'core'))).filter((path) => path.endsWith('.cpp')).map((path) => `core/${path}`).sort()];
    const programs: CppProgram[] = [
      { name: this.#tests, sources: sources(/^tests\/[^/]+\.cpp$/) },
      { name: `${this.#target}/${this.#library}`, sources: sources(/^blender\/adapter\/[^/]+\.cpp$/), shared: true },
    ].filter(({ sources }) => sources.length > 0).map((program) => ({ ...program, sources: [...program.sources, ...rules] }));
    await this.#write(join(made, 'modules/every_module.h'), this.#everyModule(sources(/^modules\/[^/]+\/rules\/add_rules\.h$/)));
    if (programs.length > 0) await this.#compiler.build(place, programs, [place.files, core, made]);
    const from = 'blender/add-on/';
    for (const path of files.filter((name) => name.startsWith(from) && !name.includes('__pycache__'))) {
      const to = join(place.candidate, this.#target, path.slice(from.length));
      await mkdir(dirname(to), { recursive: true });
      await copyFile(join(place.files, path), to);
    }
  }

  /** The list of modules. Godot has its own, and the others cannot know which ones there are. */
  #everyModule(headers: readonly string[]): string {
    const names = headers.map((path) => path.split('/')[1]!);
    return [
      '// Made by the app, from the modules that have rules.', '#pragma once', '',
      ...headers.map((path) => `#include "${path}"`), '',
      'inline void add_every_module(gunesis::GameRules &rules) {', ...names.map((name) => `	add_${name}_rules(rules);`), '}', '',
    ].join('\n');
  }

  async #write(path: string, text: string): Promise<void> {
    if (await readFile(path, 'utf8').catch(() => '') === text) return;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text);
  }
}
