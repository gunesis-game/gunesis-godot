# gunesis-godot

An app for [cf-infra](https://github.com/gunesis-game/gunesis-infra-app), set up by `gunesis-infra-app`. It builds [Godot](https://godotengine.org) from its source, without the editor, with C++ modules of its own and the code of [gunesis-core](https://github.com/gunesis-game/gunesis-core). It tests the result, and starts a game with it.

**The C++ code and the game are not in this repo.** They are in the app's folder on each developer's PC. The app's page shows where that is.

| In the app's folder `files` | What it is |
|---|---|
| `modules/<name>/` | A C++ module, as in Godot's documentation: `register_types.h`, `SCsub`, `config.py` and the code |
| `modules/<name>/rules/` | The part of a module without anything of Godot: its rules, and what objects from Blender can be. `add_rules.h` has the function `add_<name>_rules` |
| `blender/add-on/<name>/` | The add-on for Blender |
| `blender/adapter/` | C++ code that lets the add-on ask the rules |
| `tests/` | C++ code that tests the rules without Godot |
| `game/` | The project folder of the game, with `project.godot` |
| `game/from-blender/` | What was exported from Blender. It belongs to `gunesis-blender`, so do not put anything there |
| `tests.json`, beside anything | Tests, as described in the README of `gunesis-infra-app` |

While Godot is built, the code of `gunesis-core` is in a folder `core` beside the folder `modules`. A module that needs it adds `../..` to its include folders, and one of them adds the `.cpp` files to its sources. Beside both folders is `game_number.h`, with the line `#define GAME_NUMBER …`. It is calculated from the code of the core and of all modules, so programs that were made from the same code have the same number.

## What happens after a change

It starts with a change in the app's folder, or with a new release of `gunesis-core` or `gunesis-shard-manager`. Two programs are made:

| Program | For whom | What is different |
|---|---|---|
| `godot.exe` | Developers | Can start any project folder, and has the compressors for textures |
| `game.exe` | Players | Opens only an encrypted package beside it, and ignores settings and options from outside |

Before that, the parts without Godot are made, which takes seconds: the library `rules.dll` in the add-on for Blender, and `rule_tests.exe`. Both contain the rules of all modules, so what Blender says about a file is exactly what the game says. For that, the app writes `modules/every_module.h` with a function `add_every_module`. Other apps get the folder `add-on` of each release.

Then the tests run, and if all passed, this is the new release. The first build makes all of Godot, which takes minutes. Later ones only make what a change can reach, and a change that is not in the C++ code needs no build.

The key for packages is made up by chance on each PC and stays in the app's folder. It protects nothing. The real one never belongs here.

## What a game is told

Games meet in a server that the manager of [gunesis-shard-manager](https://github.com/gunesis-game/gunesis-shard-manager) starts. The app asks it where the manager is, and starts each game with these options after `--`:

| Option | What it is |
|---|---|
| `--manager=` | The address of the manager |
| `--certificate=` | The path of its public certificate, which is in each release as `development/certificate` |
| `--player=` | A name, another one for each game |

Tests get a manager of their own, which begins with nothing. In the options of a test, `{manager}` is its address, and `{content}` the folder with what came from Blender. A test that needs something from there has to be a longer one, with `long`. Otherwise a new add-on could not get to Blender before Blender has exported with it. If `gunesis-shard-manager` is not open, the tests wait for it.

## What comes from Blender

[gunesis-blender](https://github.com/gunesis-game/gunesis-blender) gives what was exported there, and the app puts it into `game/from-blender/`. Nothing is built or tested because of that, and it is not a part of a release. For each file the page has a button that shows it by itself. For that the game needs a scene `show.tscn`, which is started with `--show=` and the path of the file, such as `res://from-blender/level.glb`, and with no manager.

## Work on the app

```sh
pnpm install
pnpm run test
pnpm run try --data <a folder outside of any repo>
```

The tests use a small stand-in for Godot, and the real compiler, Python and SCons. `try` runs the app without the launcher, and keeps its files in the given folder.

- `src/godot-app.ts` says what is different about this app, and has the two programs.
- `src/blender-builder.ts` makes the add-on for Blender, and the tests of the rules.
- `src/godot-builder.ts` makes the programs, with Godot's own build.
- `src/build_godot.py` runs that build without the command prompt, and lets it finish properly when the app has to stop.
- `src/module-code.ts` puts the modules and the core where the build can write beside them.
- `src/content-key.ts` keeps the made-up key.
- `src/game-starter.ts` starts one to four games, and tells them where the manager is.
- `src/content-taker.ts` puts what comes from Blender into the game, and shows a file of it.
- `src/programs.ts` lists every program that may run.
