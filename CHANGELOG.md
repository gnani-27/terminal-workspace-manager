# Changelog

## 0.0.2

- Added Google Antigravity IDE support (`.antigravity/terminals.json` and `.vscode/terminals.json` discovery, schema validation, and host detection).
- Prevented duplicate terminal creation across concurrent restores, debounced file-watcher reloads, duplicate config entries, and persisted terminal sessions (`isTransient: true`).
- Guarded missing working directories so non-existent `cwd` paths are skipped with a warning instead of failing terminal launch.
- Enabled split-pane grouping via `parentTerminal` and fixed startup command execution (`sendText(..., true)`).
- Switched build/packaging workflow to `pnpm` (`vsce` + `ovsx`).

## 0.0.1

- Initial release of Terminal Workspace Manager.
- Added restore-on-open support from `.vscode/terminals.json`.
- Added save, delete and reload commands.
- Added configuration watcher and schema.
