/**
 * @module save
 *
 * Implements the "Save Layout" command.
 *
 * Inspects managed terminals and generates a JSON document saved to
 * `.vscode/terminals.json` or `.antigravity/terminals.json` after user
 * confirmation when overwriting an existing file.
 */

import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import { ExtensionConstants, ITerminalsFile } from "./models";
import { Logger } from "./logger";
import { parser } from "./parser";
import { restoreService } from "./restore";

/**
 * Service for saving a terminal layout to disk.
 */
export class SaveService {
  private readonly logger = Logger.getInstance();

  /**
   * Exports the current terminal layout into `terminals.json`.
   */
  public async saveLayout(): Promise<void> {
    const terminals = restoreService.getTerminalManager().getManagedTerminals();
    if (terminals.length === 0) {
      vscode.window.showWarningMessage(
        "No managed terminals are available to save.",
      );
      return;
    }

    const existing = await parser.findConfigPath();
    const targetPath = existing?.path ?? parser.getConfigPath();
    if (existing) {
      const overwrite = await vscode.window.showWarningMessage(
        `A ${path.basename(path.dirname(targetPath))}/terminals.json file already exists. Overwrite it?`,
        { modal: true },
        "Yes",
        "No",
      );
      if (overwrite !== "Yes") {
        this.logger.info("Save cancelled by user.");
        return;
      }
    }

    const existingConfig = existing ? await parser.loadConfiguration() : undefined;

    const content: ITerminalsFile = {
      version: ExtensionConstants.SCHEMA_VERSION,
      ...(existingConfig?.autoRun !== undefined
        ? { autoRun: existingConfig.autoRun }
        : {}),
      terminals: terminals.map((managed) => ({
        name: managed.config.name,
        cwd: managed.config.cwd,
        shell: managed.config.shell,
        icon: managed.config.icon,
        color: managed.config.color,
        command: managed.config.command,
        commandFile: managed.config.commandFile,
        show: managed.config.show,
        restore: managed.config.restore,
        autoRun: managed.config.autoRun,
        group: managed.config.group,
        order: managed.config.order,
        delay: managed.config.delay,
        clear: managed.config.clear,
        env: managed.config.env,
        workspaceFolder: managed.config.workspaceFolder,
        closeOnExit: managed.config.closeOnExit,
      })),
    };

    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, JSON.stringify(content, null, 2));
    const displayRelative = `${path.basename(path.dirname(targetPath))}/${ExtensionConstants.CONFIG_FILENAME}`;
    vscode.window.showInformationMessage(
      `Terminal layout saved to ${displayRelative}`,
    );
    this.logger.info("Layout saved", { path: targetPath });
  }
}

export const saveService = new SaveService();
