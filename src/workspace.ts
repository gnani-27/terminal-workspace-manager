/**
 * @module workspace
 *
 * Watches for workspace changes and configuration-file updates so the
 * terminal layout can be reloaded automatically when needed.
 */

import * as vscode from "vscode";
import { ExtensionConstants } from "./models";
import { Logger } from "./logger";
import { restoreService } from "./restore";

const CONFIG_RELOAD_DEBOUNCE_MS = 250;

/**
 * Manages workspace-level watchers for `.vscode/terminals.json` and
 * `.antigravity/terminals.json`.
 */
export class WorkspaceWatcher implements vscode.Disposable {
  private readonly logger = Logger.getInstance();
  private readonly disposables: vscode.Disposable[] = [];
  private readonly watcher = vscode.workspace.createFileSystemWatcher(
    ExtensionConstants.CONFIG_GLOB,
  );
  private debounceTimer: ReturnType<typeof setTimeout> | undefined;

  public constructor() {
    this.disposables.push(
      this.watcher,
      this.watcher.onDidChange(() => this.scheduleConfigReload()),
      this.watcher.onDidCreate(() => this.scheduleConfigReload()),
      this.watcher.onDidDelete(() => this.scheduleConfigReload()),
    );
  }

  /**
   * Disposes the watcher, pending timers, and its subscriptions.
   */
  public dispose(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = undefined;
    }
    vscode.Disposable.from(...this.disposables).dispose();
  }

  /**
   * Debounces rapid file-watcher events so a single save triggers one reload.
   */
  private scheduleConfigReload(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = undefined;
      void this.handleConfigChange();
    }, CONFIG_RELOAD_DEBOUNCE_MS);
  }

  /**
   * Handles config changes by reloading the terminal layout.
   */
  private async handleConfigChange(): Promise<void> {
    try {
      this.logger.info("Configuration changed; reloading terminals.");
      await restoreService.restoreLayout({
        disposeExisting: true,
        showProgress: false,
        rerunIfInFlight: true,
        isAutoRestore: true,
      });
    } catch (error) {
      this.logger.error(
        "Failed to reload terminals after configuration change.",
        error,
      );
    }
  }
}
