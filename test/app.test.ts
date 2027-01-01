import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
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
int module();
int main() {
	std::printf("%s module %d compressors %d overrides %d paths %d\\n", engine(), module(), COMPRESSORS, OVERRIDES, PATHS);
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
assert "SCRIPT_AES256_ENCRYPTION_KEY" not in os.environ
env.Append(CPPDEFINES={"COMPRESSORS": int(arguments.get("cvtt_export_templates") == "yes"), "OVERRIDES": int(arguments.get("disable_overrides") != "yes"), "PATHS": int(arguments.get("disable_path_overrides", "yes") == "no")})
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
  return { app, files, candidate, workspace, build, say };
}

test('it waits for the code of the core', async (t) => {
  const dataDir = await folder(t);
  await write(join(dataDir, '@gunesis-game/gunesis-godot/Work/files'), modules);
  const root = await startTestRoot({ projects: [join(import.meta.dirname, '..')], port: 0, identity: { user: 'u', email: 'u@example.test' }, dataDir, clear: false, freshInstances: false });
  t.after(() => root.close());
  for (const end = Date.now() + 30_000; ; await wait(200)) {
    const page = await (await fetch(root.origin)).text();
    if (/Waiting for gunesis-core/.test(page)) return;
    assert.ok(Date.now() < end, `the page never said what it waits for:\n${page}`);
  }
});

test('Godot is built from the modules and the core, without a program for players', async (t) => {
  const { app, candidate, workspace, build, say } = await prepare(t);
  await build();
  assert.deepEqual((await readdir(candidate)).sort(), ['code', 'development', 'godot.exe']);
  assert.equal(await readFile(join(candidate, 'development/certificate'), 'utf8'), 'public');
  assert.equal(await say('godot.exe'), '9.9.custom_build module 23 compressors 1 overrides 1 paths 1');
  for (const { program, options, says } of app.tests()) assert.ok((await say(program)).includes(says![0]!) && options!.includes('--version'));
  assert.ok(!existsSync(join(workspace, 'content-key')), 'there is nothing to lock');
});

/** A module with rules, as short as possible. */
const rules = {
  'modules/own/rules/game_rules.h': '#pragma once\nnamespace gunesis { struct GameRules { int count = 0; }; }\n',
  'modules/own/rules/add_rules.h': '#pragma once\n#include "modules/own/rules/game_rules.h"\nvoid add_own_rules(gunesis::GameRules &rules);\n',
  'modules/own/rules/add_rules.cpp': '#include "modules/own/rules/add_rules.h"\n#include "core/adding.h"\nvoid add_own_rules(gunesis::GameRules &rules) { rules.count = added(rules.count, 1); }\n',
  'blender/adapter/adapter.cpp': '#include "modules/every_module.h"\nextern "C" __declspec(dllexport) int count() {\n\tgunesis::GameRules rules;\n\tadd_every_module(rules);\n\treturn rules.count;\n}\n',
  'blender/add-on/gunesis/__init__.py': 'print("add-on")\n',
  'blender/add-on/gunesis/__pycache__/old.pyc': 'old',
  // Only for the tests, so no other app gets it.
  'tests/modules/trial/SCsub': '',
  'tests/modules/trial/rules/add_rules.h': '#pragma once\n#include "modules/own/rules/game_rules.h"\nvoid add_trial_rules(gunesis::GameRules &rules);\n',
  'tests/modules/trial/rules/add_rules.cpp': '#include "modules/trial/rules/add_rules.h"\nvoid add_trial_rules(gunesis::GameRules &rules) { rules.count += 10; }\n',
  'tests/main.cpp': '#include "modules/every_module.h"\n#include <cstdio>\nint main() {\n\tgunesis::GameRules rules;\n\tadd_every_module(rules);\n\tstd::printf("rules of %d\\n", rules.count);\n}\n',
};

test('the rules are tested, the add-on is only tried, and its files are given', async (t) => {
  const { app, files, candidate, build, say } = await prepare(t);
  await write(files, rules);
  await build();
  assert.equal(await say('rule_tests.exe'), 'rules of 11');
  assert.ok(!existsSync(join(candidate, 'add-on')));
  // Another app can compile the same from what it is given. The tests stay here.
  const given = await new FileTree().list(join(candidate, 'code'), ['__pycache__']);
  assert.deepEqual(app.gives, ['code/']);
  assert.ok(app.ignores.includes('__pycache__'));
  assert.deepEqual(given, Object.keys({ ...modules, ...rules }).filter((path) => !path.startsWith('tests/') && !path.includes('__pycache__')).sort());
  // A mistake in what belongs to the add-on is found here, and not only in the app that uses it.
  await write(files, { 'blender/adapter/adapter.cpp': 'int wrong = missing;\n' });
  await assert.rejects(build(), /adapter\.cpp:1:\d+: error: .*missing/);
});

test('the tests get a manager that begins with nothing', async () => {
  const asked: unknown[] = [], place = { command: async (...words: unknown[]) => (asked.push(words), { address: '127.0.0.1:2' }) };
  assert.deepEqual(await new GodotApp().prepareTests(place as never), { manager: '127.0.0.1:2' });
  assert.deepEqual(asked, ['stop', 'manager'].map((name) => ['gunesis-shard-manager', name, { tests: true }]));
});
