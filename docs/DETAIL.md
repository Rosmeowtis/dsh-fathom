# Fathom edit hooks

English | [中文](DETAIL.zh.md)

Fathom keeps a dependency graph of the workspace and can answer two questions about a file about to change: what else breaks (blast radius), and what the change actually touched (Graph-Diff). This plugin puts those answers in front of the model at the moment it edits, by calling the Fathom CLI as a hook.

## What it does

For every file mutation the agent performs, the plugin runs the Fathom CLI twice:

- `fathom hook pre-edit` before the tool executes, so the tool result starts with the blast-radius hints for that file.
- `fathom hook post-edit` after the tool executes, so the Graph-Diff guard report follows the edit.

The hook output is appended to the tool result content the model reads; the tool itself, its arguments and its own output are untouched. The model keeps calling `edit` or `write` exactly as before and never has to know this plugin exists.

Each call is preceded by a receipt line carrying the mode, the file (plus a `+N` count for a multi-file edit), the elapsed time, and — when the hook said nothing — why:

| Receipt tail | Meaning |
| --- | --- |
| *(nothing)* | The hook produced output, printed below the receipt. |
| `· no signal` | The hook ran and had nothing to report for this file. |
| `· FAILED: <reason>` | The hook could not run: missing index, missing CLI, non-zero exit, timeout. |

Hooks are best effort: a failing hook never fails the edit, and the edit still succeeds whether or not Fathom has anything to say. What changes is that the failure is named in the tool result instead of disappearing.

Process-wide counters (calls, with output, silent, failed, failures by reason, average latency, last call) are reported by `/fathom status` and the `fathom_hook` tool's `status` action.

## Compatible tools

The plugin recognizes mutations on both tool surfaces:

| Tool | Recognized input |
| --- | --- |
| Native `edit`, `write`, `apply_patch`, `str_replace_editor` | The file the tool writes to; `str_replace_editor` with `command: "view"` is skipped because it does not mutate. |
| `dsh-hashline-edittool` `edit` | The `path` plus every `edits[].path`. |
| `dsh-hashline-edittool` `write`, `ast_edit`, `delete`, `rename` | The affected path (both sides of a rename). |

Every other tool (`read`, `grep`, `pwsh`, and so on) is ignored. Relative paths resolve against the session working directory.

## Session switches

Each session inherits the global configuration and can override it without touching anyone else:

| Command | Effect |
| --- | --- |
| `/fathom on` | Enable hooks for this session. |
| `/fathom off` | Skip hooks for this session, including one already in flight on the next edit. |
| `/fathom reset` | Drop the session override and inherit the global setting again. |
| `/fathom status` | Show whether hooks are active, which layer decided, and where the index stands. |
| `/fathom index` | Build or refresh the Fathom index for the workspace. |
| `/fathom global on` | Enable hooks for every session. |
| `/fathom global off` | Disable hooks for every session. |

The `fathom_hook` tool exposes the same controls to the model, so an agent whose edits keep landing outside the index can check status and switch the hooks itself.

## Configuration

The plugin's page in the plugin manager edits its configuration in place. Changes take effect on the next edit in the running process: no restart, no reload, no session rebuild. Session overrides stay in force across a configuration change until `/fathom reset` clears them.

Configuration covers whether hooks run at all, how long a hook may take, how much hook output may be added to a tool result, and the command used to reach the Fathom CLI.

## Requirements

- The `fathom` CLI on the session `PATH`.
- An index at `.fathom/index.db` in the workspace. Until one exists the plugin stays silent; build one with `/fathom index`, which also adds `.fathom/` to the workspace `.gitignore` (the index is machine state, not source).
