# gunesis-godot

An app for [cf-infra](https://github.com/gunesis-game/gunesis-infra-app), set up by `gunesis-infra-app`. It builds [Godot](https://godotengine.org) from its source, without the editor, with C++ modules that any game can use and the code of [gunesis-core](https://github.com/gunesis-game/gunesis-core), and tests the result. [gunesis-blender](https://github.com/gunesis-game/gunesis-blender) gets the C++ files, and makes the game with them.

**The C++ code is not in this repo.** It is in the app's folder on each developer's PC. The app's page shows where that is.

| In the app's folder `files` | What it is |
|---|---|
| `modules/<name>/` | A C++ module, as in Godot's documentation: `register_types.h`, `SCsub`, `config.py` and the code |
| `modules/<name>/rules/` | The part of a module without anything of Godot: its rules, and what objects from Blender can be. `add_rules.h` has the function `add_<name>_rules` |
| `blender/add-on/<name>/` | The add-on for Blender |
| `blender/adapter/` | C++ code that lets the add-on ask the rules |
| `tests/` | C++ code that tests the rules without Godot |
| `tests/modules/<name>/` | A C++ module that only the tests need. It is built in like the others, but no other app gets it |
| `game/` | A small Godot project for the tests, with `project.godot`. No content belongs here |
| `tests.json`, beside anything | Tests, as described in the README of `gunesis-infra-app` |

While Godot is built, the code of `gunesis-core` is in a folder `core` beside the folder `modules`. A module that needs it adds `../..` to its include folders, and one of them adds the `.cpp` files to its sources. Beside both folders is `game_number.h`, with the line `#define GAME_NUMBER …`. It is calculated from the code of the core and of all modules, so programs that were made from the same code have the same number.

## What happens after a change

It starts with a change in the app's folder, or with a new release of `gunesis-core` or `gunesis-shard-manager`. `godot.exe` is made, which can start any project folder. The program for players is only made by `gunesis-blender`.

Before that, the parts without Godot are made, which takes seconds: the library `rules.dll` of the add-on for Blender, and `rule_tests.exe`. Both contain the rules of all modules, so what Blender says about a file is exactly what the game says. For that, the app writes `modules/every_module.h` with a function `add_every_module`. The add-on itself is not in the release. It is only made here to find mistakes.

**Other apps get the code:** the folder `code` of each release has `modules/` and `blender/` as they were when the release was made. So another app can compile the same, and the add-on, together with modules of its own. It gets the code of the core from `gunesis-core`.

Then the tests run, and if all passed, this is the new release. The first build makes all of Godot, which takes minutes. Later ones only make what a change can reach, and a change that is not in the C++ code needs no build.

## What a test is told

Programs meet in a server that the manager of [gunesis-shard-manager](https://github.com/gunesis-game/gunesis-shard-manager) starts. The tests get one of their own, which begins with nothing. In the options of a test, `{manager}` is its address. `{release}/development/certificate` is its public certificate. If `gunesis-shard-manager` is not open, the tests wait for it.

## Work on the app

```sh
pnpm install
pnpm run test
pnpm run try --data <a folder outside of any repo>
```

The tests use a small stand-in for Godot, and the real compiler, Python and SCons. `try` runs the app without the launcher, and keeps its files in the given folder.

- `src/godot-app.ts` says what is different about this app. What builds Godot and the add-on is in `config/gunesis/`, because another app needs it too.
- `src/programs.ts` lists every program that may run.
