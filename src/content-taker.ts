import { existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { AppPlace } from '../config/gunesis/app-place.ts';
import type { FileTree } from '../config/gunesis/file-tree.ts';

/** Puts what was exported from Blender into the game. Nothing is built for it, and it is not a part of a release. */
export class ContentTaker {
  readonly #tree: FileTree;
  /** The app that gives the files. */
  readonly #from: string;
  /** Where they are in the game. Its name is one that the app ignores. */
  readonly folder: string;
  /** The scene that shows one file, and shows it again when it changes. */
  readonly #scene: string;
  #problem: string | undefined;
  #turn: Promise<void> = Promise.resolve();

  constructor(tree: FileTree, from: string, folder: string, scene: string) {
    this.#tree = tree;
    this.#from = from;
    this.folder = folder;
    this.#scene = scene;
  }

  /** Asks for the list, in case that something came while this app was not open. */
  async ask(place: AppPlace): Promise<void> {
    const files = await place.query(this.#from, 'content').catch(() => undefined);
    // If that app is not open, it tells the list when it starts.
    if (files !== undefined) await this.take(place, files);
  }

  /** Makes the game have exactly these files. */
  take(place: AppPlace, files: unknown): Promise<void> {
    return this.#turn = this.#turn.then(async () => {
      try {
        for (const path of await place.take(this.#from, files, this.inside)) place.log(`${path} from Blender is in the game`);
        this.#problem = undefined;
      } catch (error) {
        this.#problem = `What was exported from Blender is not in the game: ${(error as Error).message}`;
        place.log(this.#problem);
      }
    });
  }

  /** What the game has to be told to show a file, or nothing if there is no such file. */
  async options(place: AppPlace, path: string): Promise<{ scene: string; words: readonly string[] } | undefined> {
    if (!this.#ready(place) || !(await this.#files(place)).includes(path)) return undefined;
    return { scene: `res://${this.#scene}`, words: [`--show=res://${this.folder}/${path}`] };
  }

  /** The files that changed last, at most so many. */
  async newest(place: AppPlace, most: number): Promise<string[]> {
    if (!this.#ready(place)) return [];
    const times = await Promise.all((await this.#files(place)).map(async (path) => ({ path, time: (await stat(join(place.files, this.inside, path)).catch(() => undefined))?.mtimeMs ?? 0 })));
    return times.sort((one, other) => other.time - one.time).slice(0, most).map(({ path }) => path);
  }

  async lines(place: AppPlace): Promise<string[]> {
    const count = (await this.#files(place)).length;
    return [
      ...this.#problem === undefined ? [] : [this.#problem],
      count === 0 ? 'Nothing from Blender is here yet' : `${count} ${count === 1 ? 'file' : 'files'} from Blender`,
      ...count > 0 && !this.#ready(place) ? [`The game cannot show one by itself, because it has no "${this.#scene}"`] : [],
    ];
  }

  async #files(place: AppPlace): Promise<string[]> {
    return (await this.#tree.list(join(place.files, this.inside))).filter((path) => path.endsWith('.glb'));
  }

  #ready(place: AppPlace): boolean {
    return existsSync(join(place.files, 'game', this.#scene));
  }

  /** The same folder, seen from the app's files. */
  get inside(): string {
    return `game/${this.folder}`;
  }
}
