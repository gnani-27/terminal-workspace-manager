import test from "node:test";
import assert from "node:assert/strict";
import * as path from "path";
import { ConfigParser, TerminalConfigError } from "../parser";
import {
  deduplicateTerminalConfigs,
  getPreferredConfigDirs,
  isAntigravityHost,
} from "../utils";

test("parser accepts a valid terminals.json structure", () => {
  const parser = new ConfigParser();
  const config = parser.parse(
    JSON.stringify({
      version: 1,
      terminals: [
        {
          name: "Backend",
          cwd: "./backend",
          command: "npm run dev",
          show: true,
        },
      ],
    }),
  );

  assert.equal(config.terminals.length, 1);
  assert.equal(config.terminals[0].name, "Backend");
});

test("parser accepts autoRun at root and terminal levels and rejects non-booleans", () => {
  const parser = new ConfigParser();
  const config = parser.parse(
    JSON.stringify({
      version: 1,
      autoRun: false,
      terminals: [
        {
          name: "Backend",
          autoRun: false,
        },
      ],
    }),
  );

  assert.equal(config.autoRun, false);
  assert.equal(config.terminals[0].autoRun, false);

  assert.throws(
    () =>
      parser.parse(
        JSON.stringify({
          version: 1,
          autoRun: "yes",
          terminals: [],
        }),
      ),
    TerminalConfigError,
  );

  assert.throws(
    () =>
      parser.parse(
        JSON.stringify({
          version: 1,
          terminals: [{ name: "Backend", autoRun: "no" }],
        }),
      ),
    TerminalConfigError,
  );
});

test("parser rejects invalid JSON and unsupported schema versions", () => {
  const parser = new ConfigParser();
  assert.throws(() => parser.parse("{not json"), TerminalConfigError);
  assert.throws(
    () => parser.parse(JSON.stringify({ version: 2, terminals: [] })),
    TerminalConfigError,
  );
});

test("deduplicateTerminalConfigs removes duplicate name+cwd entries", () => {
  const { unique, duplicates } = deduplicateTerminalConfigs([
    { name: "Backend", resolvedCwd: "/repo/backend" },
    { name: "Backend", resolvedCwd: path.normalize("/repo/./backend") },
    { name: "Backend", resolvedCwd: "/repo/admin" },
    { name: "Frontend", resolvedCwd: "/repo/frontend" },
  ]);

  assert.equal(unique.length, 3);
  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0].name, "Backend");
});

test("Antigravity host detection prefers .antigravity config dir", () => {
  assert.equal(
    isAntigravityHost({
      env: { appName: "Antigravity", uriScheme: "antigravity" } as never,
    }),
    true,
  );
  assert.equal(
    isAntigravityHost({
      env: { appName: "Visual Studio Code", uriScheme: "vscode" } as never,
    }),
    false,
  );
  assert.deepEqual(getPreferredConfigDirs(true), [".antigravity", ".vscode"]);
  assert.deepEqual(getPreferredConfigDirs(false), [".vscode", ".antigravity"]);
});
