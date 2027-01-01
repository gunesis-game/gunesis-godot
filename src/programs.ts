import type { ChildProcesses } from '../config/child-processes.ts';

/**
 * Every program that may run because of this app, also what its programs start themselves. The launcher ends any other.
 * Whoever reviews the app looks here first.
 */
export interface Programs extends ChildProcesses<
  | 'folder:Work/packages/python/python.exe' // runs Godot's build, which starts the compiler:
  | 'folder:Work/packages/gcc/ucrt64/bin/*.exe'
  | 'folder:Work/packages/gcc/ucrt64/lib/gcc/x86_64-w64-mingw32/*/*.exe'
  | 'folder:Work/packages/gcc/ucrt64/x86_64-w64-mingw32/bin/*.exe'
  | 'folder:Work/candidates/*/files/godot.exe' // what the app has built, while it is tested
  | 'folder:Work/candidates/*/files/game.exe'
  | 'folder:Work/candidates/*/files/rule_tests.exe'
  | 'folder:Work/releases/*/files/godot.exe' // and afterwards
  | 'folder:Work/releases/*/files/game.exe'
  | 'folder:Work/releases/*/files/rule_tests.exe'
> {}
