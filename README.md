# dsh-fathom

Fathom pre-edit blast-radius hints and post-edit Graph-Diff guard hooks for DeepSeek Harness.

Every file mutation the agent makes is wrapped by two calls to the Fathom CLI — `fathom hook pre-edit` before the tool runs and `fathom hook post-edit` after it. Their stdout is appended to the tool result, so the model sees what else depends on the file before the edit and what the edit changed afterwards. The tool the model calls is unchanged, and a missing CLI, a missing index, or a failing hook simply adds nothing.

Recognized tools: native `edit`, `write`, `apply_patch`, `str_replace_editor` (its `view` command is skipped), and the `dsh-hashline-edittool` tools `edit` (the `path` plus every `edits[].path`), `write`, `ast_edit`, `delete`, `rename`. Everything else is ignored.

Session control, each inheriting the global configuration until overridden:

```
/fathom on | off | reset | status | index | global on | global off
```

The `fathom_hook` tool offers the same controls to the model. Configuration is edited on the plugin's page in the plugin manager and applies on the next edit without restarting the process.

Requires the `fathom` CLI on `PATH` and an index at `.fathom/index.db` in the workspace; `/fathom index` builds one.

Full details: [docs/DETAIL.md](docs/DETAIL.md).
