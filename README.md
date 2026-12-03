# dsh-fathom

English | [中文](README.zh.md)

Fathom pre-edit blast-radius hints and post-edit Graph-Diff guard hooks for DeepSeek Harness.

Every file mutation the agent makes is wrapped by two calls to the Fathom CLI — `fathom hook pre-edit` before the tool runs and `fathom hook post-edit` after it. Their stdout is appended to the tool result, so the model sees what else depends on the file before the edit and what the edit changed afterwards. The tool the model calls is unchanged.

Each call leaves a one-line receipt above its output, so an edit never hides whether the hooks ran:

```
── fathom pre-edit · src/index.js · 38ms
[fathom pre-edit hint for `src/index.js`]
- Direct AST dependents: ...

── fathom post-edit · src/index.js · 61ms · no signal
```

`no signal` means the hook ran and had nothing to report; `FAILED: <reason>` means it could not run at all (missing index, missing CLI, non-zero exit, timeout). `/fathom status` adds process-wide counters — calls, output, silence, failures by reason, average latency.

Recognized tools: native `edit`, `write`, `apply_patch`, `str_replace_editor` (its `view` command is skipped), and the `dsh-hashline-edittool` tools `edit` (the `path` plus every `edits[].path`), `write`, `ast_edit`, `delete`, `rename`. Everything else is ignored.

Session control, each inheriting the global configuration until overridden:

```
/fathom on | off | reset | status | index | global on | global off
```

The `fathom_hook` tool offers the same controls to the model. Configuration is edited on the plugin's page in the plugin manager and applies on the next edit without restarting the process.

Requires the `fathom` CLI on `PATH` and an index at `.fathom/index.db` in the workspace; `/fathom index` builds one and adds `.fathom/` to that workspace's `.gitignore`.

## Upstream project

dsh-fathom is the DeepSeek Harness plugin layer for [icyaaaww/fathom](https://github.com/icyaaaww/fathom), "Deterministic Codebase Context Compiler & Blast-Radius Gatekeeper for Coding Agents (Rust + Tree-sitter + MCP + Hooks)". This repository contains no Fathom CLI implementation: it only wraps the `fathom hook pre-edit` / `fathom hook post-edit` commands around DSH's file-mutating tools, so the `fathom` CLI must be installed and on `PATH`.

Full details: [docs/DETAIL.md](docs/DETAIL.md).
