import type { AppPlace } from '../config/gunesis/app-place.ts';
import type { AppRequest } from '../config/gunesis/app-request.ts';
import type { BuildPlace } from '../config/gunesis/build-place.ts';
import { FileTree } from '../config/gunesis/file-tree.ts';
import type { PagePart } from '../config/gunesis/page-part.ts';
import type { ProjectApp } from '../config/gunesis/project-app.ts';
import type { ProjectTest } from '../config/gunesis/project-test.ts';
import { GameStarter } from './game-starter.ts';
import { GodotBuilder } from './godot-builder.ts';
import type { GodotProgram } from './godot-program.ts';

/**
 * Builds Godot without its editor, with the C++ modules in the app's folder and the code of `gunesis-core`: one program
 * for developers, and one for players. The code is never in this repo.
 */
export class GodotApp implements ProjectApp {
  readonly uses = ['gunesis-core'];
  /** Godot writes into it while a game runs. */
  readonly ignores = ['.godot'];
  readonly #builder = new GodotBuilder(new FileTree());
  readonly #programs: readonly GodotProgram[] = [
    // It has to open the project folder that it is told to. The compressors make textures smaller when a game is packaged.
    { name: 'godot.exe', target: 'template_debug', options: ['disable_path_overrides=no', 'etcpak_export_templates=yes', 'cvtt_export_templates=yes'], locked: false },
    // A player must not be able to make the game open something else, or give away its content.
    { name: 'game.exe', target: 'template_release', options: ['disable_overrides=yes', 'disable_path_overrides=yes'], locked: true },
  ];
  readonly #game = new GameStarter('godot.exe');

  build(place: BuildPlace): Promise<void> {
    return this.#builder.build(place, place.release('gunesis-core'), this.#programs);
  }

  tests(): readonly ProjectTest[] {
    return this.#programs.map(({ name }) => ({ name: `${name} starts`, program: name, options: ['--headless', '--version'], says: ['custom_build'], seconds: 20, together: 'start' }));
  }

  /** `start` starts one more game, and `stop` ends all. */
  async answer({ kind, name }: AppRequest, place: AppPlace): Promise<unknown> {
    if (kind === 'command' && name === 'start') return { player: await this.#game.start(place) };
    if (kind === 'command' && name === 'stop') {
      // It can take longer than whoever asked waits.
      void this.#game.stop();
      return {};
    }
    throw new Error(`there is no ${kind} "${name}"`);
  }

  async page(): Promise<readonly PagePart[]> {
    return [{ title: 'Game', lines: this.#game.lines(), buttons: [{ label: 'Start one more', command: 'start' }, { label: 'Stop all', command: 'stop' }] }];
  }
}
