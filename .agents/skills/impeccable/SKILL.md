---
name: impeccable
description: Use Impeccable for design critique, interface audits, visual refinement, accessibility, responsive layouts, and design planning for the TAS website and dashboards.
---

Use Paul Bakaus's Impeccable workflow, sourced from [pbakaus/impeccable](https://github.com/pbakaus/impeccable).

1. From the repository root, read `.ai/prd.md` and `.ai/design.md` for the relevant TAS requirements. Keep this project context in those files. Write additional design or context files only when requested.
2. Run `bash .agents/skills/fetch-design-skill.sh impeccable`. Read `SKILL.md` in the printed directory and locate the playbook for the requested command. Use the printed directory as `<skill-base-dir>` for all upstream references and script paths, even when the upstream examples show `.agents/skills/impeccable`. Keep the working directory at the TAS repository root.
3. For an audit, inspect the requested screen and report findings with concrete examples. Make edits only when the user requests changes. Keep the product rules and the user's scope when applying upstream recommendations.
4. If the launcher or network is unavailable, use the TAS criteria and the available review tools. Report which upstream checks did not run.

Use this entry point for explicit requests such as `$impeccable critique`, `$impeccable audit`, or `$impeccable polish`. Hook activation is a separate operation.
