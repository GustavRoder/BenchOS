# BenchOS CLI Skills (Legacy Location)

This file remains for backward compatibility.

Canonical, spec-compliant skill files now live under:
- `/Users/benchos/labbook/server/agent_runtime/skills/benchos-cli/SKILL.md`
- `/Users/benchos/labbook/server/agent_runtime/skills/benchos-cli/references/COMMANDS.md`

Recent CLI changes:
- `benchos-cli api` now compacts list-style JSON output by default; use `--raw` for full payloads.
- `benchos-cli search entries ...` now returns entry titles only by default, and `search registry ...` keeps compact name/kind summaries.
