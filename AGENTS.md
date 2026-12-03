# AGENTS.md

## Documentation is bilingual

Every documentation change must update both the English source and its `.zh.md` Chinese counterpart in the same commit, and the two versions must stay in agreement in structure, links and literal values (code blocks, paths, commands, tool names, `no signal`, `FAILED: <reason>` stay in English in both).

| English | Chinese |
| --- | --- |
| `README.md` | `README.zh.md` |
| `docs/DETAIL.md` | `docs/DETAIL.zh.md` |

Adding a new documentation file means adding its `.zh.md` twin and a `[中文]` / `[English]` switch link between them.
