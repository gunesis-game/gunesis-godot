import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { AppPlace } from '../config/gunesis/app-place.ts';
import type { AppRequest } from '../config/gunesis/app-request.ts';
import type { BuildPlace } from '../config/gunesis/build-place.ts';
import { CppCompiler } from '../config/gunesis/cpp-compiler.ts';
import { FileTree } from '../config/gunesis/file-tree.ts';
import type { PagePart } from '../config/gunesis/page-part.ts';
import type { ProjectApp } from '../config/gunesis/project-app.ts';
import type { ProjectTest } from '../config/gunesis/project-test.ts';
import { BlenderBuilder } from './blender-builder.ts';
import { ContentTaker } from './content-taker.ts';
import { GameStarter } from './game-starter.ts';
import { GodotBuilder } from './godot-builder.ts';
import type { GodotProgram } from './godot-program.ts';

/**
 * Builds Godot without its editor, with the C++ modules in the app's folder and the code of `gunesis-core`: one program
 * for developers, and one for players. Also makes the add-on for Blender. The code is never in this repo.
 */
export class GodotApp implements ProjectApp {
  /** The second one starts the shards in which games meet. */
  readonly uses = ['gunesis-core', 'gunesis-shard-manager'];
  readonly #content = new ContentTaker(new FileTree(), 'gunesis-blender', 'from-blender', 'show.tscn');
  /** Godot writes into the first one while a game runs. The second one belongs to another app. */
  readonly ignores = ['.godot', this.#content.folder];
  /** The add-on for Blender, for the app that starts Blender. It always belongs to the programs in the same release. */
  readonly gives = ['add-on/'];
  readonly #tree = new FileTree();
  readonly #blender = new BlenderBuilder(this.#tree, new CppCompiler(this.#tree), 'add-on', 'gunesis/rules.dll', 'rule_tests.exe');
  readonly #builder = new GodotBuilder(this.#tree);
  readonly #programs: readonly GodotProgram[] = [
    // It has to open the project folder that it is told to. The compressors make textures smaller when a game is packaged.
    { name: 'godot.exe', target: 'template_debug', options: ['disable_path_overrides=no', 'etcpak_export_templates=yes', 'cvtt_export_templates=yes'], locked: false },
    // A player must not be able to make the game open something else, or give away its content.
    { name: 'game.exe', target: 'template_release', options: ['disable_overrides=yes', 'disable_path_overrides=yes'], locked: true },
  ];
  readonly #certificate = 'development/certificate';
  readonly #game = new GameStarter('godot.exe', 'gunesis-shard-manager', this.#certificate);

  async build(place: BuildPlace): Promise<void> {
    const core = place.release('gunesis-core');
    // First, because it says within seconds whether the rules are right.
    await this.#blender.build(place, core);
    await this.#builder.build(place, core, this.#programs);
    // A game for developers only trusts a manager that has the key of this one.
    const certificate = join(place.candidate, this.#certificate);
    await mkdir(dirname(certificate), { recursive: true });
    await copyFile(join(place.release('gunesis-shard-manager'), this.#certificate), certificate);
  }

  tests(): readonly ProjectTest[] {
    return this.#programs.map(({ name }) => ({ name: `${name} starts`, program: name, options: ['--headless', '--version'], says: ['custom_build'], seconds: 20, together: 'start' }));
  }

  /**
   * Tests get a manager of their own, which begins with nothing. `{manager}` in their options is its address, and
   * `{content}` the folder with what was exported from Blender, because the copy that they run in does not have it.
   */
  async prepareTests(place: AppPlace): Promise<Readonly<Record<string, string>>> {
    const input = { tests: true };
    await place.command('gunesis-shard-manager', 'stop', input);
    const { address } = await place.command('gunesis-shard-manager', 'manager', input) as { address: string };
    return { manager: address, content: join(place.files, this.#content.inside).replaceAll('\\', '/') };
  }

  changed(place: AppPlace): Promise<void> {
    return this.#content.ask(place);
  }

  /**
   * `start` starts one more game, `show <path>` one that only shows this file from Blender, and `stop` ends all.
   * `content` is for the app that gives what was exported from Blender.
   */
  async answer({ kind, name, input, from }: AppRequest, place: AppPlace): Promise<unknown> {
    if (kind === 'command' && name === 'start') return { player: await this.#game.start(place) };
    if (kind === 'command' && name.startsWith('show ')) {
      const content = await this.#content.options(place, name.slice('show '.length));
      if (content === undefined) throw new Error('there is no such file from Blender');
      return { player: await this.#game.start(place, content) };
    }
    if (kind === 'command' && name === 'content' && from === 'gunesis-blender') {
      // Large files take longer than that app waits.
      void this.#content.take(place, input);
      return {};
    }
    if (kind === 'command' && name === 'stop') {
      // It can take longer than whoever asked waits.
      void this.#game.stop();
      return {};
    }
    throw new Error(`there is no ${kind} "${name}"`);
  }

  async page(place: AppPlace): Promise<readonly PagePart[]> {
    const files = await this.#content.newest(place, 12);
    return [{ title: 'Game', lines: this.#game.lines(), buttons: [{ label: 'Start one more', command: 'start' }, { label: 'Stop all', command: 'stop' }] }, { title: 'From Blender', lines: await this.#content.lines(place), buttons: files.map((path) => ({ label: `Show ${path}`, command: `show ${path}` })) }];
  }
}
