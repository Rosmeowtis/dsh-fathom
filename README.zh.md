# dsh-fathom

[English](README.md) | 中文

Fathom 在 DeepSeek Harness 中的编辑前影响范围（blast radius）提示，以及编辑后 Graph-Diff 守卫钩子。

模型对文件做出的每一次修改，都会被两次 Fathom CLI 调用包住——工具执行前调 `fathom hook pre-edit`，执行后调 `fathom hook post-edit`。它们的 stdout 会附加到工具结果上，所以模型在改动之前能看到还有哪些地方依赖这个文件，改动之后能看到这次修改究竟动了什么。模型调用的工具本身没有变。

每次调用都会在输出上方留一行回执，因此一次编辑有没有走钩子永远不会被藏起来：

```
── fathom pre-edit · src/index.js · 38ms
[fathom pre-edit hint for `src/index.js`]
- Direct AST dependents: ...

── fathom post-edit · src/index.js · 61ms · no signal
```

`no signal` 表示钩子跑了，但没有可汇报的内容；`FAILED: <reason>` 表示钩子根本没能跑起来（索引缺失、CLI 缺失、非零退出、超时）。`/fathom status` 会额外给出进程级计数器——调用次数、有输出、静默、按原因分类的失败、平均耗时。

识别以下工具：原生 `edit`、`write`、`apply_patch`、`str_replace_editor`（其中的 `view` 命令会被跳过），以及 `dsh-hashline-edittool` 的 `edit`（`path` 加上每一个 `edits[].path`）、`write`、`ast_edit`、`delete`、`rename`。其余工具一律忽略。

会话级控制，在被覆盖之前都继承全局配置：

```
/fathom on | off | reset | status | index | global on | global off
```

`fathom_hook` 工具把同样的控制能力交给模型。配置在插件管理器中该插件的页面里编辑，下一次编辑即生效，无需重启进程。

需要在 `PATH` 上有 `fathom` CLI，并在工作区里有 `.fathom/index.db` 索引；`/fathom index` 会构建索引，同时把 `.fathom/` 加进该工作区的 `.gitignore`。

## 上游项目

dsh-fathom 是 [icyaaaww/fathom](https://github.com/icyaaaww/fathom) 的 DeepSeek Harness 插件层。上游用 Rust 实现，自述为 “Deterministic Codebase Context Compiler & Blast-Radius Gatekeeper for Coding Agents (Rust + Tree-sitter + MCP + Hooks)”。本仓库不包含 Fathom CLI 的任何实现：它只是把 `fathom hook pre-edit` / `fathom hook post-edit` 挂到 DSH 的文件修改工具前后，因此 `fathom` CLI 需要另行安装并位于 `PATH` 上。

完整细节见：[docs/DETAIL.zh.md](docs/DETAIL.zh.md)。
