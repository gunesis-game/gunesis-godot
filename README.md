# gunesis-godot

An app for [cf-infra](https://github.com/gunesis-game/gunesis-infra-app), set up by `gunesis-infra-app`. It builds [Godot](https://godotengine.org) from its source, without the editor, with C++ modules of its own and the code of [gunesis-core](https://github.com/gunesis-game/gunesis-core). It tests the result, and starts a game with it.

**The C++ code and the game are not in this repo.** They are in the app's folder on each developer's PC. The app's page shows where that is.

| In the app's folder `files` | What it is |
|---|---|
| `modules/<name>/` | A C++ module, as in Godot's documentation: `register_types.h`, `SCsub`, `config.py` and the code |
| `game/` | The project folder of the game, with `project.godot` |
| `tests.json`, beside anything | Tests, as described in the README of `gunesis-infra-app` |

While Godot is built, the code of `gunesis-core` is in a folder `core` beside the folder `modules`. A module that needs it adds `../..` to its include folders, and one of them adds the `.cpp` files to its sources.

## What happens after a change

It starts with a change in the app's folder, or with a new release of `gunesis-core`. Two programs are made:

| Program | For whom | What is different |
|---|---|---|
| `godot.exe` | Developers | Can start any project folder, and has the compressors for textures |
| `game.exe` | Players | Opens only an encrypted package beside it, and ignores settings and options from outside |

Then the tests run, and if all passed, this is the new release. The first build makes all of Godot, which takes minutes. Later ones only make what a change can reach, and a change that is not in the C++ code needs no build.

The key for packages is made up by chance on each PC and stays in the app's folder. It protects nothing. The real one never belongs here.

## Work on the app

```sh
pnpm install
pnpm run test
pnpm run try --data <a folder outside of any repo>
```

The tests use a small stand-in for Godot, and the real compiler, Python and SCons. `try` runs the app without the launcher, and keeps its files in the given folder.

- `src/godot-app.ts` says what is different about this app, and has the two programs.
- `src/godot-builder.ts` makes them, with Godot's own build.
- `src/build_godot.py` runs that build without the command prompt, and lets it finish properly when the app has to stop.
- `src/module-code.ts` puts the modules and the core where the build can write beside them.
- `src/content-key.ts` keeps the made-up key.
- `src/game-starter.ts` starts one to four games.
- `src/programs.ts` lists every program that may run.
