import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { AppPlace } from '../config/gunesis/app-place.ts';
import { BlenderBuilder } from '../config/gunesis/blender-builder.ts';
import type { BuildPlace } from '../config/gunesis/build-place.ts';
import { CppCompiler } from '../config/gunesis/cpp-compiler.ts';
import { FileTree } from '../config/gunesis/file-tree.ts';
import { GodotBuilder } from '../config/gunesis/godot-builder.ts';
import type { GodotProgram } from '../config/gunesis/godot-program.ts';
import type { ProjectApp } from '../config/gunesis/project-app.ts';
import type { ProjectTest } from '../config/gunesis/project-test.ts';
import { SourceFolders } from '../config/gunesis/source-folders.ts';

/**
 * Makes the C++ modules that any game can use, and the add-on for Blender. Builds Godot without its editor with them and
 * the code of `gunesis-core`, to test them. Another app gets their files, and makes a game with them. The code is never
 * in this repo.
 */
export class GodotApp implements ProjectApp {
  /** The second one starts the shards in which the games of the tests meet. */
  readonly uses = ['gunesis-core', 'gunesis-shard-manager'];
  /** Godot writes into the first one while it runs, and Python into the second one. */
  readonly ignores = ['.godot', '__pycache__'];
  /**
   * The C++ files of the modules, and everything that the add-on for Blender is made from, for an app that compiles them
   * with modules of its own. All have passed the tests of this release.
   */
  readonly gives = ['code/'];
  readonly #addOn = 'add-on';
  readonly #tree = new FileTree();
  readonly #sources = new SourceFolders(this.#tree);
  readonly #blender = new BlenderBuilder(this.#sources, new CppCompiler(this.#tree), this.#addOn, 'gunesis/rules.dll', 'rule_tests.exe');
  readonly #builder = new GodotBuilder(this.#tree, this.#sources);
  readonly #programs: readonly GodotProgram[] = [
    // It has to open the project folder that it is told to. The same options as in the game's own engine for developers.
    { name: 'godot.exe', target: 'template_debug', options: ['disable_path_overrides=no', 'etcpak_export_templates=yes', 'cvtt_export_templates=yes'], locked: false },
  ];
  readonly #certificate = 'development/certificate';

  async build(place: BuildPlace): Promise<void> {
    // Modules below `tests` are only for the tests, and are not given to others.
    const folders = [place.files, join(place.files, 'tests'), place.release('gunesis-core')];
    // First, because it says within seconds whether the rules are right.
    await this.#blender.build(place, folders);
    // That was only to find mistakes. Who uses it compiles it with more modules.
    await this.#tree.remove(join(place.candidate, this.#addOn));
    await this.#builder.build(place, folders, this.#programs);
    for (const name of ['modules', 'blender']) await this.#tree.copy(join(place.files, name), join(place.candidate, 'code', name));
    // A program for developers only trusts a manager that has the key of this one.
    const certificate = join(place.candidate, this.#certificate);
    await mkdir(dirname(certificate), { recursive: true });
    await copyFile(join(place.release('gunesis-shard-manager'), this.#certificate), certificate);
  }

  tests(): readonly ProjectTest[] {
    return this.#programs.map(({ name }) => ({ name: `${name} starts`, program: name, options: ['--headless', '--version'], says: ['custom_build'], seconds: 20, together: 'start' }));
  }

  /** Tests get a manager of their own, which begins with nothing. `{manager}` in their options is its address. */
  async prepareTests(place: AppPlace): Promise<Readonly<Record<string, string>>> {
    const input = { tests: true };
    await place.command('gunesis-shard-manager', 'stop', input);
    const { address } = await place.command('gunesis-shard-manager', 'manager', input) as { address: string };
    return { manager: address };
  }
}
