/**
 * @module restore
 *
 * Coordinates the terminal restoration workflow.
 *
 * Responsibilities:
 * - load and validate configuration
 * - order terminals according to their `order` value
 * - group terminals that share a `group` so they split together
 * - create terminals in the correct sequence
 */

import * as vscode from "vscode";
import { IResolvedTerminalConfig, IRestoreOptions } from "./models";
import { Logger } from "./logger";
import { parser } from "./parser";
import { TerminalManager } from "./terminal";
import { deduplicateTerminalConfigs } from "./utils";

/**
 * Orchestrates the restore flow for the configured terminals.
 */
export class RestoreService {
  private readonly logger = Logger.getInstance();
  private readonly terminalManager = new TerminalManager();
  private inFlightRestore: Promise<void> | undefined;
  private pendingRerunOptions: IRestoreOptions | undefined;

  /**
   * Restores the workspace layout from configuration, coalescing concurrent
   * calls so duplicate terminals are never created.
   */
  public restoreLayout(options: IRestoreOptions = {}): Promise<void> {
    if (this.inFlightRestore) {
      if (options.rerunIfInFlight) {
        this.pendingRerunOptions = options;
      } else {
        this.logger.info(
          "Restore already in progress; coalescing concurrent restore call.",
        );
      }
      return this.inFlightRestore;
    }

    this.inFlightRestore = this.executeRestoreQueue(options).finally(() => {
      this.inFlightRestore = undefined;
    });

    return this.inFlightRestore;
  }

  private async executeRestoreQueue(
    initialOptions: IRestoreOptions,
  ): Promise<void> {
    let nextOptions: IRestoreOptions | undefined = initialOptions;

    while (nextOptions) {
      const currentOptions = nextOptions;
      this.pendingRerunOptions = undefined;
      await this.executeSingleRestore(currentOptions);
      nextOptions = this.pendingRerunOptions;
    }
  }

  private async executeSingleRestore(options: IRestoreOptions): Promise<void> {
    const disposeExisting = options.disposeExisting ?? true;
    const showProgress = options.showProgress ?? true;
    const isAutoRestore = options.isAutoRestore ?? false;

    const { autoRun, terminals: configs } =
      await parser.resolveLayoutConfiguration();

    if (isAutoRestore && !autoRun) {
      this.logger.info(
        "Skipping automatic terminal restore on open because autoRun is false.",
      );
      return;
    }

    if (disposeExisting) {
      this.terminalManager.disposeManagedTerminals();
    }

    if (configs.length === 0) {
      this.logger.warn("No terminals configured for restoration.");
      return;
    }

    const { unique, duplicates } = deduplicateTerminalConfigs(configs);
    for (const duplicate of duplicates) {
      this.logger.warn("Skipping duplicate terminal entry in configuration", {
        name: duplicate.name,
        cwd: duplicate.resolvedCwd,
      });
    }

    const sorted = this.sortTerminals(unique);
    const groups = this.groupBySplitGroup(sorted);

    if (showProgress) {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: "Restoring terminal layout",
          cancellable: false,
        },
        async () => {
          await this.createInOrder(groups);
        },
      );
    } else {
      await this.createInOrder(groups);
    }
  }

  /**
   * Returns the terminal manager used by this service.
   */
  public getTerminalManager(): TerminalManager {
    return this.terminalManager;
  }

  /**
   * Sorts terminals by explicit order, falling back to array position.
   */
  private sortTerminals(
    configs: readonly IResolvedTerminalConfig[],
  ): IResolvedTerminalConfig[] {
    return [...configs].sort((left, right) => {
      const leftOrder = left.order ?? Number.POSITIVE_INFINITY;
      const rightOrder = right.order ?? Number.POSITIVE_INFINITY;
      if (leftOrder !== rightOrder) {
        return leftOrder - rightOrder;
      }
      return configs.indexOf(left) - configs.indexOf(right);
    });
  }

  /**
   * Groups terminals by shared `group` so sibling terminals open together.
   *
   * The current implementation preserves the order of the first terminal in
   * each group while keeping grouped terminals adjacent in the create queue.
   */
  private groupBySplitGroup(
    configs: readonly IResolvedTerminalConfig[],
  ): IResolvedTerminalConfig[][] {
    const groups: IResolvedTerminalConfig[][] = [];

    for (const config of configs) {
      if (!config.group) {
        groups.push([config]);
        continue;
      }

      const key = config.group;
      const existingGroup = groups.find((entry) =>
        entry.some((item) => item.group === key),
      );
      if (existingGroup) {
        existingGroup.push(config);
      } else {
        groups.push([config]);
      }
    }

    return groups;
  }

  /**
   * Creates terminals in the correct order, splitting grouped terminals beside
   * the first terminal in their group.
   */
  private async createInOrder(
    groups: readonly IResolvedTerminalConfig[][],
  ): Promise<void> {
    for (const group of groups) {
      let parentTerminal: vscode.Terminal | undefined;
      for (const config of group) {
        const splitLocation = parentTerminal ? { parentTerminal } : undefined;
        const created = await this.terminalManager.createTerminal(
          config,
          splitLocation,
        );
        if (!parentTerminal && created) {
          parentTerminal = created;
        }
      }
    }
  }
}

export const restoreService = new RestoreService();
