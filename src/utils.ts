/**
 * @module utils
 *
 * Small helpers shared across modules.
 */

import * as path from "path";
import type * as vscode from "vscode";
import { ExtensionConstants } from "./models";

/**
 * Returns `true` when the given value is a non-empty string.
 */
export function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Detects whether the extension is running inside Google Antigravity IDE.
 */
export function isAntigravityHost(
  vscodeApi?: Pick<typeof import("vscode"), "env">,
): boolean {
  const env = vscodeApi?.env;
  if (!env) {
    return false;
  }

  const appName = env.appName?.toLowerCase() ?? "";
  const uriScheme = env.uriScheme?.toLowerCase() ?? "";
  return appName.includes("antigravity") || uriScheme.includes("antigravity");
}

/**
 * Returns config directory names in preference order for the active host IDE.
 */
export function getPreferredConfigDirs(isAntigravity: boolean): readonly string[] {
  return isAntigravity
    ? [ExtensionConstants.ANTIGRAVITY_CONFIG_DIR, ExtensionConstants.CONFIG_DIR]
    : [ExtensionConstants.CONFIG_DIR, ExtensionConstants.ANTIGRAVITY_CONFIG_DIR];
}

/**
 * Normalizes a file-system path for reliable identity comparisons.
 */
export function normalizePathForComparison(targetPath: string): string {
  const normalized = path.normalize(targetPath);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

/**
 * Builds a stable deduplication key for a resolved terminal configuration.
 */
export function getTerminalIdentityKey(name: string, cwd?: string): string {
  const normalizedName = name.trim();
  const normalizedCwd = cwd ? normalizePathForComparison(cwd) : "";
  return `${normalizedName}::${normalizedCwd}`;
}

/**
 * Deduplicates terminal configurations by `(name, resolvedCwd)`, keeping the
 * first occurrence and returning any skipped entries.
 */
export function deduplicateTerminalConfigs<
  T extends { readonly name: string; readonly resolvedCwd: string },
>(configs: readonly T[]): { unique: T[]; duplicates: T[] } {
  const seen = new Set<string>();
  const unique: T[] = [];
  const duplicates: T[] = [];

  for (const config of configs) {
    const key = getTerminalIdentityKey(config.name, config.resolvedCwd);
    if (seen.has(key)) {
      duplicates.push(config);
      continue;
    }

    seen.add(key);
    unique.push(config);
  }

  return { unique, duplicates };
}

/**
 * Extracts the working directory from an existing VS Code terminal's creation options.
 */
export function extractTerminalCwd(terminal: vscode.Terminal): string | undefined {
  const options = terminal.creationOptions;
  if (!options || !("cwd" in options) || !options.cwd) {
    return undefined;
  }

  return typeof options.cwd === "string" ? options.cwd : options.cwd.fsPath;
}
