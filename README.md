# Terminal Workspace Manager

Terminal Workspace Manager is a VS Code and **Google Antigravity IDE** extension that restores a custom terminal layout from `.vscode/terminals.json` or `.antigravity/terminals.json`.

## Features

- Restore terminals automatically when a workspace opens in VS Code or Antigravity
- Supports both `.vscode/terminals.json` and `.antigravity/terminals.json` (Antigravity prefers `.antigravity/terminals.json` and falls back to `.vscode/terminals.json`)
- Prevent duplicate terminal creation across concurrent reloads, file-watcher events, duplicate config entries, and persisted editor sessions
- Create terminals with names, icons, colors, shells, cwd, and env
- Support grouped split terminals, ordering, delays, clear commands, and startup files
- Watch configuration files for changes and reload automatically (debounced)
- Save the current layout back to JSON with a confirmation prompt

## Installation

1. Install the extension from the marketplace (or install the generated `.vsix` via **Extensions → Install from VSIX...**).
2. Create `.vscode/terminals.json` or `.antigravity/terminals.json` in your workspace.
3. Reload the window or run **Terminal Workspace Manager: Restore Layout**.

## Commands

- `Terminal Workspace Manager: Restore Layout` (`terminalWorkspaceManager.restore`)
- `Terminal Workspace Manager: Save Layout` (`terminalWorkspaceManager.save`)
- `Delete All Managed Terminals` (`terminalWorkspaceManager.delete`)
- `Reload configuration` (`terminalWorkspaceManager.reload`)

## Example configuration

```json
{
  "version": 1,
  "autoRun": true,
  "terminals": [
    {
      "name": "Backend",
      "workspaceFolder": "backend",
      "cwd": "./backend",
      "shell": "zsh",
      "icon": "server",
      "color": "terminal.ansiGreen",
      "command": "npm run dev",
      "autoRun": true,
      "show": false,
      "restore": true,
      "group": "backend",
      "order": 1,
      "delay": 0,
      "env": {
        "NODE_ENV": "development"
      }
    }
  ]
}
```

### `autoRun` Option

- **Root level (`"autoRun": true | false`, default `true`)**: Controls whether terminals are automatically restored when the workspace opens. Set `"autoRun": false` to only restore when you manually run **Terminal Workspace Manager: Restore Layout** or **Reload configuration**.
- **Terminal level (`"autoRun": true | false`, default `true`)**: Controls whether `command` / `commandFile` runs automatically when that terminal is created. Set `"autoRun": false` to open the terminal shell without executing its startup command.

## Development (pnpm)

```bash
pnpm install
pnpm run compile
pnpm test
```

## Packaging & Publishing

### Build a `.vsix` package

```bash
pnpm run package
```

This creates `terminal-workspace-manager-<version>.vsix`, which you can install locally in Antigravity or VS Code using **Install from VSIX...**.

### Publish to Open VSX (for Antigravity IDE / VSCodium / Cursor)

1. Sign in at <https://open-vsx.org> with an Eclipse Foundation account and sign the **Publisher Agreement** in your profile.
2. Create an **Access Token** on Open VSX.
3. Create your namespace (`GnanendraP`) once and publish:

```bash
# Create namespace (first time only)
pnpm exec ovsx create-namespace GnanendraP -p <OPEN_VSX_TOKEN>

# Publish directly from source with pnpm
OVSX_PAT=<OPEN_VSX_TOKEN> pnpm run publish:ovsx

# Or publish the packaged .vsix directly
pnpm run package
pnpm exec ovsx publish terminal-workspace-manager-0.0.1.vsix -p <OPEN_VSX_TOKEN>
```

### Publish to Visual Studio Marketplace (for VS Code)

```bash
# Login once with a Visual Studio Marketplace PAT
pnpm exec vsce login GnanendraP

# Publish
pnpm run publish:vscode
```

## Icons

The extension accepts any VS Code `ThemeIcon` id such as `server`, `person`, `package`, `shield`, `database`, `cloud`, `symbol-method`, `terminal`.

## Colors

The extension accepts any VS Code theme color such as `terminal.ansiGreen`, `terminal.ansiBlue`, `terminal.ansiRed`, `terminal.ansiYellow`, `terminal.ansiMagenta`, `terminal.ansiCyan`.

## Troubleshooting

- If the JSON is invalid, the extension shows an error message and logs the reason.
- If the configuration file is missing, the extension logs a warning instead of crashing.
- Use the output channel named `"Terminal Workspace Manager"` for detailed logs.
