---
name: design-taste-frontend
description: Use Leonxlnx's Taste Skill to propose visual directions, design, or review the public-facing TAS landing and product pages. Use a cabinet-focused workflow for application screens.
---

Use the Taste Skill workflow from [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill).

1. From the repository root, read `.ai/prd.md` and `.ai/design.md`. Establish the purpose, audience, and primary action. Apply the project's product facts and design criteria to any directions proposed by the skill.
2. Run `bash .agents/skills/fetch-design-skill.sh design-taste-frontend`. Read `SKILL.md` in the printed directory and use that directory for upstream `<skill>` paths. The original bundle includes reference pages, templates, assets, and the browser checker. Use Node.js 22+ and Chrome, Edge, or Chromium for the upstream verification workflow.
3. For a concept request, present distinct directions before implementation. For a build, start from the chosen direction, use suitable licensed assets, and verify the actual rendered page. Apply changes within the requested surface.
4. If the bundle or browser is unavailable, continue the requested concept or review using available project materials and report which upstream checks could not run.

Invoke with `$design-taste-frontend`, followed by the public page and the design task.
