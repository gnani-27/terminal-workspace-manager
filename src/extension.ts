import * as vscode from "vscode";
import { Logger } from "./logger";
import { registerCommands } from "./commands";
import { restoreService } from "./restore";
import { isAntigravityHost } from "./utils";
import { WorkspaceWatcher } from "./workspace";

/**
 * Activates the extension when VS Code or Antigravity starts, or when a
 * relevant command is invoked.
 */
export function activate(context: vscode.ExtensionContext): void {
  const logger = Logger.getInstance();
  logger.info("Extension activated", {
    host: vscode.env.appName,
    antigravity: isAntigravityHost(vscode),
  });

  const disposables = registerCommands();
  context.subscriptions.push(...disposables);
  context.subscriptions.push(restoreService.getTerminalManager());

  const workspaceWatcher = new WorkspaceWatcher();
  context.subscriptions.push(workspaceWatcher);

  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      logger.info("Workspace folders changed; restoring layout.");
      void restoreService.restoreLayout({
        disposeExisting: true,
        showProgress: false,
        rerunIfInFlight: true,
        isAutoRestore: true,
      });
    }),
  );

  void restoreService
    .restoreLayout({
      disposeExisting: true,
      showProgress: false,
      isAutoRestore: true,
    })
    .catch((error) => {
      logger.error("Initial restore failed", error);
    });
}

/**
 * Cleans up the extension on deactivation.
 */
export function deactivate(): void {
  restoreService.getTerminalManager().dispose();
  Logger.getInstance().dispose();
}
