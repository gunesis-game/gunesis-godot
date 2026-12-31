"""Runs Godot's build (SCons) in this process, the way an app needs it:

- No program is started through the command prompt, which an app may not use.
- When the app closes the input of this script, nothing new begins. What is being compiled is finished, and SCons
  saves what is done, so that the next build goes on from there.

It changes inner parts of SCons 4.11, so look at it again when SCons gets a new version.
"""

import ctypes
import os
import subprocess
import sys
import threading
import time
from ctypes import wintypes

import SCons.Platform.win32
import SCons.Script
import SCons.Taskmaster.Job


class DirectPopen(subprocess.Popen):
    """Starts the program itself, and gives it an empty input."""

    def __init__(self, args, *others, **settings):
        settings["shell"] = False
        if settings.get("stdin") is None:
            settings["stdin"] = subprocess.DEVNULL
        super().__init__(args, *others, **settings)


def spawn_directly(words, env):
    """SCons calls this with a command for the command prompt, such as [cmd, "/C", '"g++ -c ..."']."""
    command = words
    if len(words) == 3 and words[1].upper() == "/C":
        command = words[2]
        if command.startswith('"') and command.endswith('"'):
            command = command[1:-1]
    try:
        return DirectPopen(command, env={str(name): str(value) for name, value in env.items()}).wait()
    except OSError as error:
        print(f"error: {command if isinstance(command, str) else command[0]}: {error.strerror}", file=sys.stderr)
        return 127


class Stopper:
    """Notices that the input was closed, and tells SCons to begin nothing new."""

    def __init__(self):
        self.lock = threading.Lock()
        self.stopping = False
        self.running = []

    def follow(self, jobs):
        with self.lock:
            self.running.append(jobs)
            if self.stopping:
                self.end(jobs)

    def forget(self, jobs):
        with self.lock:
            self.running.remove(jobs)

    def end(self, jobs):
        jobs.job.taskmaster.stop()
        jobs.job.interrupted.set()

    def watch(self):
        """Only looks at the input. Reading it would hold up the programs that are started meanwhile."""
        windows = ctypes.WinDLL("kernel32", use_last_error=True)
        windows.GetStdHandle.restype = wintypes.HANDLE
        windows.GetFileType.argtypes = [wintypes.HANDLE]
        windows.PeekNamedPipe.argtypes = [wintypes.HANDLE, wintypes.LPVOID, wintypes.DWORD, wintypes.LPVOID, wintypes.LPVOID, wintypes.LPVOID]
        line = windows.GetStdHandle(-10)
        if windows.GetFileType(line) != 3:  # Not a pipe: somebody started it by hand.
            return
        while windows.PeekNamedPipe(line, None, 0, None, None, None):
            time.sleep(0.2)
        with self.lock:
            self.stopping = True
            for jobs in self.running:
                self.end(jobs)


stopper = Stopper()
jobs_class = SCons.Taskmaster.Job.Jobs
begin, finish = jobs_class._setup_sig_handler, jobs_class._reset_sig_handler


def begin_and_follow(self):
    begin(self)
    stopper.follow(self)


def finish_and_forget(self):
    stopper.forget(self)
    finish(self)


jobs_class._setup_sig_handler, jobs_class._reset_sig_handler = begin_and_follow, finish_and_forget
subprocess.Popen = DirectPopen
SCons.Platform.win32.exec_spawn = spawn_directly
threading.Thread(target=stopper.watch, daemon=True).start()
os.environ.pop("SCONSFLAGS", None)
SCons.Script.main()
