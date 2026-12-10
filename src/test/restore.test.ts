import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import Module from "module";

interface FakeTerminal {
  name: string;
  creationOptions: Record<string, unknown>;
  exitStatus: undefined | { code: number };
  disposed: boolean;
  sentTexts: Array<{ text: string; addNewLine?: boolean }>;
  shownArgs: Array<boolean | undefined>;
  dispose(): void;
  show(preserveFocus?: boolean): void;
  sendText(text: string, addNewLine?: boolean): void;
}

function createVscodeHarness(workspacePath: string) {
  const activeTerminals: FakeTerminal[] = [];
  const closeListeners: Array<(t: FakeTerminal) => void> = [];
  let createCalls = 0;

  const vscodeMock = {
    env: {
      appName: "Antigravity",
      uriScheme: "antigravity",
    },
    Uri: {
      file: (fsPath: string) => ({ fsPath }),
    },
    ProgressLocation: {
      Notification: 15,
    },
    Disposable: {
      from: (...items: Array<{ dispose?: () => void }>) => ({
        dispose: () => items.forEach((item) => item.dispose?.()),
      }),
    },
    workspace: {
      workspaceFolders: [
        {
          name: "root",
          uri: { fsPath: workspacePath },
        },
      ],
      fs: {
        readFile: async (uri: { fsPath: string }) => fs.readFile(uri.fsPath),
      },
      createFileSystemWatcher: () => ({
        onDidChange: () => ({ dispose: () => undefined }),
        onDidCreate: () => ({ dispose: () => undefined }),
        onDidDelete: () => ({ dispose: () => undefined }),
        dispose: () => undefined,
      }),
    },
    window: {
      get terminals() {
        return activeTerminals;
      },
      onDidCloseTerminal: (listener: (t: FakeTerminal) => void) => {
        closeListeners.push(listener);
        return { dispose: () => undefined };
      },
      createOutputChannel: () => ({
        appendLine: () => undefined,
        show: () => undefined,
        dispose: () => undefined,
      }),
      createTerminal: (options: Record<string, unknown>) => {
        createCalls += 1;
        const terminal: FakeTerminal = {
          name: String(options.name ?? "terminal"),
          creationOptions: options,
          exitStatus: undefined,
          disposed: false,
          sentTexts: [],
          shownArgs: [],
          dispose() {
            terminal.disposed = true;
            const idx = activeTerminals.indexOf(terminal);
            if (idx >= 0) {
              activeTerminals.splice(idx, 1);
            }
            for (const listener of closeListeners) {
              listener(terminal);
            }
          },
          show(preserveFocus?: boolean) {
            terminal.shownArgs.push(preserveFocus);
          },
          sendText(text: string, addNewLine?: boolean) {
            terminal.sentTexts.push({ text, addNewLine });
          },
        };
        activeTerminals.push(terminal);
        return terminal;
      },
      withProgress: async (
        _opts: unknown,
        task: () => Promise<void>,
      ): Promise<void> => {
        await task();
      },
      showInformationMessage: () => undefined,
      showWarningMessage: () => undefined,
      showErrorMessage: () => undefined,
    },
  };

  return {
    vscodeMock,
    activeTerminals,
    getCreateCalls: () => createCalls,
  };
}

async function withVscodeMock<T>(
  workspacePath: string,
  run: (harness: ReturnType<typeof createVscodeHarness>) => Promise<T>,
): Promise<T> {
  const harness = createVscodeHarness(workspacePath);
  const moduleLoader = Module as unknown as {
    _load: (request: string, parent: unknown, isMain: boolean) => unknown;
  };
  const originalLoad = moduleLoader._load;

  moduleLoader._load = function (
    request: string,
    parent: unknown,
    isMain: boolean,
  ) {
    if (request === "vscode") {
      return harness.vscodeMock;
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    for (const moduleName of [
      "../restore",
      "../terminal",
      "../logger",
      "../parser",
    ]) {
      delete require.cache[require.resolve(moduleName)];
    }

    return await run(harness);
  } finally {
    moduleLoader._load = originalLoad;
  }
}

test("RestoreService prevents duplicate terminals across concurrent restores and pre-existing sessions", async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "twm-test-"));
  const antigravityDir = path.join(tempRoot, ".antigravity");
  await fs.mkdir(antigravityDir, { recursive: true });
  await fs.writeFile(
    path.join(antigravityDir, "terminals.json"),
    JSON.stringify({
      version: 1,
      terminals: [
        {
          name: "Backend",
          cwd: ".",
          command: "echo backend",
          delay: 30,
          group: "dev",
        },
        {
          name: "Backend",
          cwd: ".",
          command: "echo duplicate-in-config",
        },
        {
          name: "Frontend",
          cwd: ".",
          command: "echo frontend",
          group: "dev",
        },
        {
          name: "MissingDir",
          cwd: "./does-not-exist",
          command: "echo never",
        },
      ],
    }),
  );

  try {
    await withVscodeMock(tempRoot, async (harness) => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { RestoreService } = require("../restore") as typeof import("../restore");
      const service = new RestoreService();

      // Concurrent restore calls should coalesce into a single execution.
      await Promise.all([
        service.restoreLayout({ disposeExisting: true, showProgress: false }),
        service.restoreLayout({ disposeExisting: true, showProgress: false }),
      ]);

      assert.equal(harness.getCreateCalls(), 2);
      assert.equal(harness.activeTerminals.length, 2);
      assert.equal(harness.activeTerminals[0].name, "Backend");
      assert.equal(
        harness.activeTerminals[0].creationOptions.isTransient,
        true,
      );
      assert.deepEqual(harness.activeTerminals[0].sentTexts, [
        { text: "echo backend", addNewLine: true },
      ]);
      assert.equal(harness.activeTerminals[1].name, "Frontend");
      assert.deepEqual(harness.activeTerminals[1].creationOptions.location, {
        parentTerminal: harness.activeTerminals[0],
      });

      // Running restore without disposing should not create duplicate terminals.
      await service.restoreLayout({
        disposeExisting: false,
        showProgress: false,
      });
      assert.equal(harness.getCreateCalls(), 2);
      assert.equal(harness.activeTerminals.length, 2);

      // Simulate an existing session-restored terminal before a fresh RestoreService runs.
      const freshService = new RestoreService();
      await freshService.restoreLayout({
        disposeExisting: true,
        showProgress: false,
      });
      assert.equal(harness.getCreateCalls(), 2);
      assert.equal(harness.activeTerminals.length, 2);
      assert.equal(
        freshService.getTerminalManager().getManagedTerminals().length,
        2,
      );

      service.getTerminalManager().dispose();
      freshService.getTerminalManager().dispose();
    });
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});

test("RestoreService respects root and per-terminal autoRun settings", async () => {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "twm-autorun-"));
  const vscodeDir = path.join(tempRoot, ".vscode");
  await fs.mkdir(vscodeDir, { recursive: true });
  await fs.writeFile(
    path.join(vscodeDir, "terminals.json"),
    JSON.stringify({
      version: 1,
      autoRun: false,
      terminals: [
        {
          name: "ManualShell",
          cwd: ".",
          command: "echo should-not-run",
          autoRun: false,
        },
        {
          name: "AutoCmd",
          cwd: ".",
          command: "echo runs-on-manual-restore",
          autoRun: true,
        },
      ],
    }),
  );

  try {
    await withVscodeMock(tempRoot, async (harness) => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { RestoreService } = require("../restore") as typeof import("../restore");
      const service = new RestoreService();

      // Automatic restore on workspace open should be skipped when root autoRun is false.
      await service.restoreLayout({
        disposeExisting: true,
        showProgress: false,
        isAutoRestore: true,
      });
      assert.equal(harness.getCreateCalls(), 0);
      assert.equal(harness.activeTerminals.length, 0);

      // Manual restore still runs, while terminal-level autoRun: false skips sending command.
      await service.restoreLayout({
        disposeExisting: true,
        showProgress: false,
      });
      assert.equal(harness.getCreateCalls(), 2);
      assert.equal(harness.activeTerminals[0].name, "ManualShell");
      assert.deepEqual(harness.activeTerminals[0].sentTexts, []);
      assert.equal(harness.activeTerminals[1].name, "AutoCmd");
      assert.deepEqual(harness.activeTerminals[1].sentTexts, [
        { text: "echo runs-on-manual-restore", addNewLine: true },
      ]);

      service.getTerminalManager().dispose();
    });
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
});
