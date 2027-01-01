import { mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { AppPlace } from '../config/gunesis/app-place.ts';
import type { StartedProgram } from '../config/gunesis/started-program.ts';

/** Starts the game from the app's files, up to a few times at once, as if several players had one each. */
export class GameStarter {
  readonly #program: string;
  /** The app that knows where games meet. */
  readonly #manager: string;
  /** Its public certificate, in a release. */
  readonly #certificate: string;
  readonly #players = [1, 2, 3, 4];
  /** Where the window of each player opens, so that none covers another one completely. */
  readonly #places = ['8,40', '952,40', '8,500', '952,500'];
  /** The running games, by the number of their player. */
  readonly #running = new Map<number, StartedProgram>();
  #last: string | undefined;

  constructor(program: string, manager: string, certificate: string) {
    this.#program = program;
    this.#manager = manager;
    this.#certificate = certificate;
  }

  /** Starts the whole game, or only one scene, which then needs no place to meet. */
  async start(place: AppPlace, only?: { scene: string; words: readonly string[] }): Promise<number> {
    const release = await place.release();
    if (release === undefined) throw new Error('there is no release yet');
    const game = join(place.files, 'game');
    if (!existsSync(join(game, 'project.godot'))) throw new Error('there is no game yet: it belongs in the folder "game" of the app\'s files');
    // Godot keeps settings and shaders where Windows says. Each player gets a place in the app's folder instead.
    const folder = (player: number, ...inside: string[]): string => join(place.workspace, 'players', String(player), ...inside);
    for (const player of this.#players) await mkdir(folder(player, 'temporary'), { recursive: true });
    const words = only?.words ?? [`--manager=${await this.#address(place)}`, `--certificate=${join(release, this.#certificate)}`];
    // Nothing waits from here on, so two who ask at the same moment get different numbers.
    const player = this.#players.find((number) => !this.#running.has(number));
    if (player === undefined) throw new Error(`${this.#players.length} games are running already`);
    const own = folder(player), temporary = folder(player, 'temporary');
    const program = place.start(join(release, this.#program), ['--path', game, ...only === undefined ? [] : [only.scene], '--position', this.#places[player - 1]!, '--', ...words, `--player=player ${player}`], { window: true, environment: { APPDATA: own, LOCALAPPDATA: own, PROGRAMDATA: own, TEMP: temporary, TMP: temporary } });
    this.#running.set(player, program);
    void program.ended.then(({ code, output }) => this.#ending(player, code, output), (error: Error) => `Player ${player} could not be started: ${error.message}`).then((line) => {
      this.#running.delete(player);
      this.#last = line;
      place.log(line);
    });
    return player;
  }

  /** It starts the manager if that does not run. */
  async #address(place: AppPlace): Promise<string> {
    const { address } = await place.command(this.#manager, 'manager') as { address?: unknown };
    if (typeof address !== 'string') throw new Error(`${this.#manager} did not say where the manager is`);
    return address;
  }

  #ending(player: number, code: number | null, output: string): string {
    const said = output.split(/\r?\n/).filter((line) => line !== '').slice(-5).join(' | ');
    return `Player ${player} ended with ${code ?? 'force'}${code === 0 || said === '' ? '' : `: ${said}`}`;
  }

  async stop(): Promise<void> {
    await Promise.all([...this.#running.values()].map((program) => program.finish()));
  }

  lines(): readonly string[] {
    const running = [...this.#running].sort(([one], [other]) => one - other).map(([player, { since }]) => `Player ${player} runs since ${since.toLocaleTimeString('en-GB')}`);
    return running.length > 0 ? running : [this.#last ?? 'Not running'];
  }
}
