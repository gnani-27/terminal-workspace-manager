/**
 * @module terminal
 *
 * Wraps VS Code terminal creation and management with a small, testable API.
 *
 * This layer is responsible for:
 * - creating terminals from resolved config
 * - assigning icon, color, cwd, shell and env
 * - delaying startup commands and running optional clear commands
 * - tracking which terminals were created by this extension
 */

import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import { IManagedTerminal, IResolvedTerminalConfig } from "./models";
import { Logger } from "./logger";
import {
  extractTerminalCwd,
  getTerminalIdentityKey,
  normalizePathForComparison,
} from "./utils";

/**
 * Service that creates and manages VS Code / Antigravity terminals for a
 * restored layout.
 */
export class TerminalManager implements vscode.Disposable {
  private readonly logger = Logger.getInstance();
  private readonly managedTerminals = new Set<IManagedTerminal>();
  private readonly disposingTerminals = new Set<vscode.Terminal>();
  private readonly inFlightCreations = new Set<string>();
  private readonly disposables: vscode.Disposable[] = [];

  public constructor() {
    this.disposables.push(
      vscode.window.onDidCloseTerminal((closedTerminal) => {
        this.disposingTerminals.delete(closedTerminal);
        for (const managed of this.managedTerminals) {
          if (managed.terminal === closedTerminal) {
            this.managedTerminals.delete(managed);
          }
        }
      }),
    );
  }

  /**
   * Creates a terminal from a resolved configuration entry, or reuses an
   * already-active matching terminal to prevent duplicates.
   */
  public async createTerminal(
    config: IResolvedTerminalConfig,
    location?: vscode.TerminalOptions["location"],
  ): Promise<vscode.Terminal | undefined> {
    const key = getTerminalIdentityKey(config.name, config.resolvedCwd);
    if (this.inFlightCreations.has(key)) {
      this.logger.info("Skipping duplicate in-flight terminal creation", {
        name: config.name,
        cwd: config.resolvedCwd,
      });
      return this.findMatchingActiveTerminal(config);
    }

    if (!(await this.directoryExists(config.resolvedCwd))) {
      this.logger.warn(
        "Skipping terminal creation; starting directory does not exist",
        {
          name: config.name,
          cwd: config.resolvedCwd,
        },
      );
      return undefined;
    }

    const existing = this.findMatchingActiveTerminal(config);
    if (existing) {
      this.ensureTracked(existing, config);
      this.logger.info(
        "Skipping duplicate terminal creation; matching active terminal already exists",
        {
          name: config.name,
          cwd: config.resolvedCwd,
        },
      );
      if (config.show) {
        existing.show(true);
      }
      return existing;
    }

    this.inFlightCreations.add(key);
    try {
      const terminal = vscode.window.createTerminal({
        name: config.name,
        cwd: config.resolvedCwd,
        env: this.buildEnvironment(config),
        iconPath: this.resolveIcon(config),
        color: this.resolveColor(config),
        shellPath: config.resolvedShellPath,
        shellArgs: undefined,
        location,
        isTransient: true,
      });

      this.managedTerminals.add({
        terminal,
        config,
        createdAt: Date.now(),
      });

      this.logger.info("Terminal created", {
        name: config.name,
        cwd: config.resolvedCwd,
      });

      if (config.show) {
        terminal.show(true);
      }

      if (config.autoRun !== false) {
        if (config.delay && config.delay > 0) {
          await this.wait(config.delay);
        }

        if (config.clear) {
          this.sendText(terminal, "clear");
        }

        if (config.command) {
          this.sendText(terminal, config.command);
        }

        if (config.commandFile) {
          const resolvedFilePath = path.isAbsolute(config.commandFile)
            ? config.commandFile
            : path.resolve(config.resolvedCwd, config.commandFile);
          const resolvedFile = vscode.Uri.file(resolvedFilePath);
          try {
            const data = await vscode.workspace.fs.readFile(resolvedFile);
            this.sendText(terminal, Buffer.from(data).toString("utf8"));
          } catch (error) {
            this.logger.warn("Unable to read startup file", {
              error,
              commandFile: resolvedFilePath,
            });
          }
        }
      } else {
        this.logger.info("Skipping startup command execution; autoRun is false", {
          name: config.name,
        });
      }

      if (config.closeOnExit) {
        terminal.show(false);
      }

      return terminal;
    } finally {
      this.inFlightCreations.delete(key);
    }
  }

  /**
   * Disposes every terminal created or adopted by this extension.
   */
  public disposeManagedTerminals(): void {
    const toDispose = Array.from(this.managedTerminals);
    this.managedTerminals.clear();

    for (const managedTerminal of toDispose) {
      this.disposingTerminals.add(managedTerminal.terminal);
      managedTerminal.terminal.dispose();
    }
  }

  /**
   * Disposes event listeners and all managed terminals.
   */
  public dispose(): void {
    this.disposeManagedTerminals();
    vscode.Disposable.from(...this.disposables).dispose();
    this.disposables.length = 0;
  }

  /**
   * Returns the list of currently active managed terminals.
   */
  public getManagedTerminals(): readonly IManagedTerminal[] {
    return Array.from(this.managedTerminals).filter(
      (managed) =>
        managed.terminal.exitStatus === undefined &&
        !this.disposingTerminals.has(managed.terminal),
    );
  }

  /**
   * Finds an active terminal matching the given config by name and cwd.
   */
  private findMatchingActiveTerminal(
    config: IResolvedTerminalConfig,
  ): vscode.Terminal | undefined {
    const targetCwd = normalizePathForComparison(config.resolvedCwd);

    for (const managed of this.managedTerminals) {
      if (
        managed.terminal.exitStatus !== undefined ||
        this.disposingTerminals.has(managed.terminal)
      ) {
        continue;
      }

      if (managed.config.name.trim() === config.name.trim()) {
        const managedCwd = normalizePathForComparison(
          (managed.config as Partial<IResolvedTerminalConfig>).resolvedCwd ??
            managed.config.cwd ??
            "",
        );
        if (!managedCwd || managedCwd === targetCwd) {
          return managed.terminal;
        }
      }
    }

    for (const terminal of vscode.window.terminals) {
      if (
        terminal.exitStatus !== undefined ||
        this.disposingTerminals.has(terminal)
      ) {
        continue;
      }

      if (terminal.name.trim() !== config.name.trim()) {
        continue;
      }

      const existingCwd = extractTerminalCwd(terminal);
      if (
        !existingCwd ||
        normalizePathForComparison(existingCwd) === targetCwd
      ) {
        return terminal;
      }
    }

    return undefined;
  }

  /**
   * Ensures an existing matching terminal is tracked in `managedTerminals`.
   */
  private ensureTracked(
    terminal: vscode.Terminal,
    config: IResolvedTerminalConfig,
  ): void {
    for (const managed of this.managedTerminals) {
      if (managed.terminal === terminal) {
        return;
      }
    }

    this.managedTerminals.add({
      terminal,
      config,
      createdAt: Date.now(),
    });
  }

  /**
   * Builds the effective environment for a terminal.
   */
  private buildEnvironment(
    config: IResolvedTerminalConfig,
  ): Record<string, string> | undefined {
    if (!config.env || Object.keys(config.env).length === 0) {
      return undefined;
    }

    return { ...config.env };
  }

  /**
   * Resolves an icon for the terminal tab.
   */
  private resolveIcon(
    config: IResolvedTerminalConfig,
  ): vscode.ThemeIcon | undefined {
    if (!config.icon) {
      return undefined;
    }

    return { id: config.icon } as vscode.ThemeIcon;
  }

  /**
   * Resolves a color for the terminal tab.
   */
  private resolveColor(
    config: IResolvedTerminalConfig,
  ): vscode.TerminalOptions["color"] | undefined {
    if (!config.color) {
      return undefined;
    }

    return { id: config.color } as vscode.ThemeColor;
  }

  /**
   * Sends text into a terminal and executes it.
   */
  private sendText(terminal: vscode.Terminal, text: string): void {
    const trimmed = text.replace(/\r?\n$/, "");
    if (trimmed.length === 0) {
      return;
    }
    terminal.sendText(trimmed, true);
  }

  /**
   * Waits a number of milliseconds.
   */
  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Checks whether the target path exists and is a directory.
   */
  private async directoryExists(dirPath: string): Promise<boolean> {
    try {
      const stats = await fs.stat(dirPath);
      return stats.isDirectory();
    } catch {
      return false;
    }
  }
}
