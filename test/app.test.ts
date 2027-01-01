import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import type { AppPlace } from '../config/gunesis/app-place.ts';
import { FileTree } from '../config/gunesis/file-tree.ts';
import { JsonFile } from '../config/gunesis/json-file.ts';
import { PackageFolders } from '../config/gunesis/package-folders.ts';
import { ProgramStarter } from '../config/gunesis/program-starter.ts';
import { startTestRoot } from '../node_modules/.pnpm-config/@gunesis-game/pnpm-plugin-gunesis-infra/pnpmfile.mjs';
import { GodotApp } from '../src/godot-app.ts';

/**
 * Stands for Godot, whose full build takes minutes: it has the same options and names, and also starts the compiler
 * through the command prompt, which the start script must prevent. A folder "slow" makes it take its time.
 */
const engine = {
  'core/engine.h': '#pragma once\nconst char *engine();\n',
  'core/engine.cpp': '#include "core/engine.h"\nconst char *engine() { return "9.9.custom_build"; }\n',
  'main.cpp': `#include "core/engine.h"
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <windows.h>
int module();
int main(int count, char **words) {
	std::printf("%s module %d locked %d compressors %d overrides %d\\n", engine(), module(), LOCKED, COMPRESSORS, OVERRIDES);
	std::fflush(stdout);
	if (count > 2 && std::strcmp(words[1], "--path") == 0) {
		if (!PATHS) return 1;
		STARTUPINFOA how;
		GetStartupInfoA(&how);
		std::puts((how.dwFlags & STARTF_USESHOWWINDOW) && how.wShowWindow == SW_HIDE ? "hidden" : "shown");
		std::printf("in %s for %s\\n", words[2], std::getenv("APPDATA"));
		for (int at = 3; at < count; at++) std::printf("told %s\\n", words[at]);
		std::fflush(stdout);
		while (std::getchar() != EOF) {}
	}
}
`,
  SConstruct: `
import glob, os, subprocess, time
from pathlib import Path
arguments = dict(ARGUMENTS)
target, modules = arguments.pop("target"), arguments.pop("custom_modules")
assert arguments.pop("platform") == "windows" and arguments.pop("use_mingw") == "yes" and arguments.pop("scu_build") == "yes"
assert b"16.2.0" in subprocess.Popen("x86_64-w64-mingw32-gcc --version", shell=True, stdout=subprocess.PIPE).communicate()[0]
env = Environment(tools=["mingw"], ENV={"PATH": os.environ["PATH"], "TEMP": os.environ["TEMP"], "TMP": os.environ["TMP"]}, CPPPATH=["."], CCFLAGS=["-O0"], LINKFLAGS=["-static", "-mwindows"])
def spawn(sh, escape, cmd, args, env):
    program = subprocess.Popen(" ".join([cmd] + args[1:]), stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, shell=False, env=env, text=True)
    said = program.communicate()[1]
    if program.wait():
        print(said)
    return program.returncode
env["SPAWN"] = spawn
key = os.environ.get("SCRIPT_AES256_ENCRYPTION_KEY", "")
env.Append(CPPDEFINES={"LOCKED": len(key), "COMPRESSORS": int(arguments.get("cvtt_export_templates") == "yes"), "OVERRIDES": int(arguments.get("disable_overrides") != "yes"), "PATHS": int(arguments.get("disable_path_overrides", "yes") == "no")})
sources = ["main.cpp", "core/engine.cpp"]
for module in sorted(glob.glob(modules + "/*")):
    Export("env", "sources")
    SConscript(module + "/SCsub")
def slowly(target, source, env):
    time.sleep(1)
    Path(str(target[0])).write_text("done")
steps = [env.Command("slow/%d.txt" % step, ["slow/%d.txt" % (step - 1)] if step else [], slowly) for step in range(8)] if os.path.exists("slow") else []
program = env.Program("bin/godot.windows.%s.x86_64.exe" % target, [env.Object("%s.%s.o" % (os.path.splitext(source)[0], target), source) for source in sources])
Requires(program, steps)
`,
};
const core = { 'core/adding.h': '#pragma once\nint added(int one, int other);\n', 'core/adding.cpp': '#include "core/adding.h"\nint added(int one, int other) { return one + other; }\n' };
const modules = {
  'modules/own/SCsub': 'import glob\nImport("env", "sources")\nhere = Dir(".").abspath\nenv.Append(CPPPATH=[here + "/../.."])\nsources += sorted(glob.glob(here + "/*.cpp") + glob.glob(here + "/../../core/*.cpp"))\n',
  'modules/own/own.cpp': '#include "core/adding.h"\n#include "core/engine.h"\nint module() { return added(20, 3); }\n',
};

async function folder(t: TestContext): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'app-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }));
  return dir;
}

async function write(dir: string, files: Record<string, string>): Promise<void> {
  for (const [name, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, name)), { recursive: true });
    await writeFile(join(dir, name), text);
  }
}

/** An app with a small stand-in for Godot, and the real compiler, Python and SCons. */
async function prepare(t: TestContext) {
  const programs = new ProgramStarter(), tree = new FileTree(), log: string[] = [];
  // Before the folder is removed, because they run in it.
  t.after(() => programs.stop(5));
  const dir = await folder(t);
  const packages = new PackageFolders(join(import.meta.dirname, '../package.json'), join(dir, 'packages'), tree, new JsonFile(join(dir, 'packages.json'), {}));
  const files = join(dir, 'files'), shared = join(dir, 'core'), manager = join(dir, 'manager'), candidate = join(dir, 'candidate'), workspace = join(dir, 'workspace'), source = join(dir, 'godot'), app = new GodotApp();
  await write(dir, { 'package/package.json': JSON.stringify({ version: '9.9.0-1' }) });
  await write(source, engine);
  await write(shared, core);
  await write(manager, { 'development/certificate': 'public' });
  await mkdir(workspace);
  await write(files, modules);
  const build = async (stop = new AbortController()): Promise<void> => {
    log.length = 0;
    await tree.empty(candidate);
    await app.build({
      files, candidate, workspace, signal: stop.signal,
      run: (program, options, settings) => programs.runWell(program, options, settings, stop.signal),
      joined: async (name) => name === '@gunesis-game/godot' ? source : packages.joined(name),
      package: (name) => name === '@gunesis-game/godot' ? join(dir, 'package') : packages.find(name),
      release: (name) => name === 'gunesis-core' ? shared : name === 'gunesis-shard-manager' ? manager : assert.fail(name),
      log: (text) => log.push(text),
    });
  };
  const say = async (name: string): Promise<string> => (await programs.runWell(join(candidate, name), ['--headless', '--version'])).output.trim();
  const python = async (): Promise<string> => join(await packages.joined('@gunesis-game/python'), 'python.exe');
  return { python, programs, app, files, shared, candidate, workspace, source, log, build, say };
}

test('it waits for the code of the core', async (t) => {
  const dataDir = await folder(t);
  await write(join(dataDir, '@gunesis-game/gunesis-godot/Work/files'), modules);
  const root = await startTestRoot({ projects: [join(import.meta.dirname, '..')], port: 0, identity: { user: 'u', email: 'u@example.test' }, dataDir, clear: false, freshInstances: false });
  t.after(() => root.close());
  for (const end = Date.now() + 30_000; ; await wait(200)) {
    const page = await (await fetch(root.origin)).text();
    if (/Waiting for gunesis-core/.test(page) && /Start one more/.test(page)) return;
    assert.ok(Date.now() < end, `the page never said what it waits for:\n${page}`);
  }
});

test('both programs are built from the modules and the core, and only when something has changed', async (t) => {
  const { app, files, shared, candidate, workspace, source, log, build, say } = await prepare(t);
  await build();
  assert.deepEqual((await readdir(candidate)).sort(), ['development', 'game.exe', 'godot.exe']);
  assert.equal(await readFile(join(candidate, 'development/certificate'), 'utf8'), 'public');
  assert.deepEqual([await say('godot.exe'), await say('game.exe')], ['9.9.custom_build module 23 locked 0 compressors 1 overrides 1', '9.9.custom_build module 23 locked 64 compressors 0 overrides 0']);
  for (const { program, options, says } of app.tests()) assert.ok((await say(program)).includes(says![0]!) && options!.includes('--version'));
  const key = await readFile(join(workspace, 'content-key'), 'utf8');
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.ok(!log.join().includes(key));

  // Every game that was made from the same code has the same number.
  const number = () => readFile(join(workspace, 'code/game_number.h'), 'utf8'), first = await number();
  assert.match(first, /^#define GAME_NUMBER 0x[0-9a-f]{16}ULL$/m);

  // Content does not need a build.
  await write(files, { 'game/level.txt': 'one' });
  await build();
  assert.deepEqual(log, []);
  assert.match(await say('game.exe'), /module 23/);
  assert.equal(await number(), first);

  // A change that leaves the compiled file as large as before still arrives, and nothing else is compiled again.
  const engineObject = join(source, 'core/engine.template_debug.o'), before = (await stat(engineObject)).mtimeMs;
  await write(files, { 'modules/own/own.cpp': modules['modules/own/own.cpp'].replace('20, 3', '20, 4') });
  await build();
  assert.deepEqual([await say('godot.exe'), await say('game.exe')].map((line) => /module \d+/.exec(line)![0]), ['module 24', 'module 24']);
  const second = await number();
  assert.notEqual(second, first);
  assert.equal((await stat(engineObject)).mtimeMs, before);
  await write(shared, { 'core/adding.cpp': core['core/adding.cpp'].replace('one + other', 'one * other') });
  await build();
  assert.match(await say('godot.exe'), /module 80/);
  assert.ok(![first, second].includes(await number()));

  // A mistake says where it is, and the next build works again.
  await write(files, { 'modules/own/own.cpp': 'int module() { return missing; }\n' });
  await assert.rejects(build(), /own\.cpp:1:\d+: error: .*missing/);
  await rm(join(files, 'modules/own/own.cpp'));
  await write(files, { 'modules/own/other.cpp': 'int module() { return 5; }\n' });
  await build();
  assert.match(await say('godot.exe'), /module 5 /);
  assert.ok(!existsSync(join(workspace, 'code/modules/own/own.cpp')));

  await write(shared, { 'core/engine.h': '' });
  await assert.rejects(build(), /both have a file core\/engine\.h/);
});

/** A module with rules, as short as possible. */
const rules = {
  'modules/own/rules/game_rules.h': '#pragma once\nnamespace gunesis { struct GameRules { int count = 0; }; }\n',
  'modules/own/rules/add_rules.h': '#pragma once\n#include "modules/own/rules/game_rules.h"\nvoid add_own_rules(gunesis::GameRules &rules);\n',
  'modules/own/rules/add_rules.cpp': '#include "modules/own/rules/add_rules.h"\n#include "core/adding.h"\nvoid add_own_rules(gunesis::GameRules &rules) { rules.count = added(rules.count, 1); }\n',
  'blender/adapter/adapter.cpp': '#include "modules/every_module.h"\nextern "C" __declspec(dllexport) int count() {\n\tgunesis::GameRules rules;\n\tadd_every_module(rules);\n\treturn rules.count;\n}\n',
  'blender/add-on/gunesis/__init__.py': 'print("add-on")\n',
  'blender/add-on/gunesis/__pycache__/old.pyc': 'old',
  'tests/main.cpp': '#include "modules/every_module.h"\n#include <cstdio>\nint main() {\n\tgunesis::GameRules rules;\n\tadd_every_module(rules);\n\tstd::printf("rules of %d\\n", rules.count);\n}\n',
};

test('the add-on for Blender and the tests get the rules of all modules', async (t) => {
  const { app, files, candidate, programs, build, say, python } = await prepare(t);
  const count = async (): Promise<string> => (await programs.runWell(await python(), ['-c', 'import ctypes, sys; print(ctypes.CDLL(sys.argv[1]).count())', join(candidate, 'add-on/gunesis/rules.dll')])).output.trim();
  await write(files, rules);
  await build();
  assert.deepEqual([await say('rule_tests.exe'), await count()], ['rules of 1', '1']);
  assert.deepEqual((await new FileTree().list(join(candidate, 'add-on'))).sort(), ['gunesis/__init__.py', 'gunesis/rules.dll']);
  assert.deepEqual(app.gives, ['add-on/']);
  await write(files, { 'modules/more/SCsub': '' });
  await write(files, Object.fromEntries(Object.entries(rules).filter(([path]) => path.includes('add_rules')).map(([path, text]) => [path.replace('own', 'more'), text.replaceAll('own/rules/add', 'more/rules/add').replaceAll('own_rules', 'more_rules')])));
  await build();
  assert.deepEqual([await say('rule_tests.exe'), await count()], ['rules of 2', '2']);

  // A mistake in the rules is told before Godot is built.
  await write(files, { 'modules/own/rules/add_rules.cpp': 'int wrong = missing;\n' });
  await assert.rejects(build(), /modules\/own\/rules\/add_rules\.cpp[^]*missing/);
});

test('a build that has to stop finishes what it is doing, and goes on from there', async (t) => {
  const { source, build, say } = await prepare(t);
  await mkdir(join(source, 'slow'));
  const stop = new AbortController(), building = build(stop);
  let over = false;
  building.catch(() => over = true);
  for (const end = Date.now() + 60_000; !existsSync(join(source, 'slow/1.txt')); await wait(50)) assert.ok(!over && Date.now() < end, 'it never began');
  const asked = Date.now();
  stop.abort(new Error('stopped'));
  await assert.rejects(building, /stopped/);
  assert.ok(Date.now() - asked < 8_000, `it took ${Date.now() - asked} ms`);
  const done = (await readdir(join(source, 'slow'))).length;
  assert.ok(done < 6, `${done} steps were done`);
  const first = (await stat(join(source, 'slow/0.txt'))).mtimeMs;
  await build();
  assert.match(await say('godot.exe'), /module 23/);
  assert.equal((await stat(join(source, 'slow/0.txt'))).mtimeMs, first, 'what was done was done again');
});

test('the game is started for up to four players, each with a place of their own', async (t) => {
  const { programs, app, files, candidate, workspace, log, build } = await prepare(t);
  let release: string | undefined, answer: unknown = { address: '127.0.0.1:1' };
  const asked: unknown[] = [];
  const place: AppPlace = {
    files, workspace, release: async () => release,
    start: (program, options, settings) => programs.start(program, options, settings),
    command: async (...words) => (asked.push(words), answer),
    run: assert.fail, query: assert.fail, log: (text) => log.push(text),
    used: assert.fail, joined: assert.fail, give: assert.fail, take: assert.fail,
  };
  const ask = (name: string) => app.answer({ kind: 'command', name, input: undefined, from: undefined }, place);
  await assert.rejects(ask('start'), /no release yet/);
  await build();
  release = candidate;
  await assert.rejects(ask('start'), /no game yet/);
  await write(files, { 'game/project.godot': '' });
  answer = {};
  await assert.rejects(ask('start'), /did not say where the manager is/);
  answer = { address: '127.0.0.1:2' };
  asked.length = 0;
  // Four at the same moment, in any order.
  const players = await Promise.all([1, 2, 3, 4].map(() => ask('start'))) as { player: number }[];
  assert.deepEqual(players.map(({ player }) => player).sort(), [1, 2, 3, 4]);
  await assert.rejects(ask('start'), /4 games are running already/);
  assert.deepEqual(asked, Array(5).fill(['gunesis-shard-manager', 'manager']));
  assert.match((await app.page(place))[0]!.lines!.join('\n'), /^(?:Player \d runs since .*\n?){4}$/);
  for (const end = Date.now() + 10_000; !programs.running().every((one) => one.output().includes('told --player=')); await wait(20)) assert.ok(Date.now() < end, 'they never began');
  assert.equal(new Set(programs.running().map((one) => /for (.*)/.exec(one.output())![1]!.trim())).size, 4);
  assert.ok(programs.running().every((one) => one.output().includes('shown')), 'people see the window');
  const told = programs.running().map((one) => [...one.output().matchAll(/^told (.*?)\r?$/gm)].map(([, word]) => word));
  assert.ok(told.every(([position, , line, address, certificate]) => position === '--position' && line === '--' && address === '--manager=127.0.0.1:2' && certificate === `--certificate=${join(candidate, 'development/certificate')}`));
  assert.deepEqual(told.map((words) => words[5]).sort(), [1, 2, 3, 4].map((number) => `--player=player ${number}`));
  await ask('stop');
  for (const end = Date.now() + 10_000; programs.running().length > 0; await wait(20)) assert.ok(Date.now() < end, 'they never ended');
  await wait(20);
  assert.match((await app.page(place))[0]!.lines!.join('\n'), /^Player \d ended with 0$/);
  await assert.rejects(ask('other'), /there is no command "other"/);

  assert.equal(new Set(told.map((words) => words[1])).size, 4, 'no window covers another one');

  // Tests get a manager that begins with nothing.
  asked.length = 0;
  assert.deepEqual(await app.prepareTests(place), { manager: '127.0.0.1:2', content: `${files.replaceAll('\\', '/')}/game/from-blender` });
  assert.deepEqual(asked, ['stop', 'manager'].map((name) => ['gunesis-shard-manager', name, { tests: true }]));
});

test('what was exported from Blender gets into the game, and can be shown by itself', async (t) => {
  const { programs, app, files, candidate, workspace, log, build } = await prepare(t);
  const taken: unknown[][] = [];
  let failing = true, open = false;
  const list = [{ path: 'levels/one.glb', size: 3, hash: '0'.repeat(64) }];
  const place: AppPlace = {
    files, workspace, release: async () => candidate,
    start: (program, options, settings) => programs.start(program, options, settings),
    query: async (...words) => open ? (assert.deepEqual(words, ['gunesis-blender', 'content']), list) : Promise.reject(new Error('gunesis-blender is not open')),
    take: async (...words) => {
      taken.push(words);
      if (failing) throw new Error('it is not shared');
      await write(files, { 'game/from-blender/levels/one.glb': 'one' });
      return ['levels/one.glb'];
    },
    run: assert.fail, command: assert.fail, used: assert.fail, joined: assert.fail, give: assert.fail, log: (text) => log.push(text),
  };
  const ask = (name: string, from?: string) => app.answer({ kind: 'command', name, input: list, from }, place), page = async () => JSON.stringify((await app.page(place))[1]);
  await build();
  await write(files, { 'game/project.godot': '' });
  await app.changed(place);
  assert.deepEqual(taken, [], 'that app is not open');
  assert.match(await page(), /Nothing from Blender is here yet/);
  open = true;
  await app.changed(place);
  assert.deepEqual(taken, [['gunesis-blender', list, 'game/from-blender']]);
  assert.match(await page(), /is not in the game: it is not shared/);
  failing = false;
  await assert.rejects(ask('content', 'gunesis-core'), /there is no command/);
  await ask('content', 'gunesis-blender');
  for (const end = Date.now() + 5_000; !(await page()).includes('1 file from Blender'); await wait(10)) assert.ok(Date.now() < end, await page());
  assert.ok(log.includes('levels/one.glb from Blender is in the game') && !(await page()).includes('not shared'));
  assert.ok(app.ignores.includes('from-blender'), 'it does not start a build');

  await assert.rejects(ask('show levels/one.glb'), /no such file/);
  assert.match(await page(), /it has no \\"show\.tscn/);
  await write(files, { 'game/show.tscn': '' });
  assert.match(await page(), /"label":"Show levels\/one\.glb","command":"show levels\/one\.glb"/);
  await assert.rejects(ask('show ../project.godot'), /no such file/);
  // It needs no manager.
  await ask('show levels/one.glb');
  for (const end = Date.now() + 10_000; !programs.running()[0]?.output().includes('told --player='); await wait(20)) assert.ok(Date.now() < end, 'it never began');
  assert.deepEqual([...programs.running()[0]!.output().matchAll(/^told (.*?)\r?$/gm)].map(([, word]) => word), ['res://show.tscn', '--position', '8,40', '--', '--show=res://from-blender/levels/one.glb', '--player=player 1']);
});
