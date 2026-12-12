---
version: 1
slug: "src-features-session-panel"
primary_target: "src/features/session-panel"
related_targets: []
---

# Session panel

Lead with live Activity. Keep finished work under Earlier, with kind icons and trailing status in both groups. The Sections menu controls visibility per viewer. Before the first message show only project-level sections. Worktree, branch and changes belong below the composer.

- Dock at 1044 px of chat width. Below that, float above the composer. Follow the session panel dimensions and float shadow in DESIGN.md.
- Only workflows expand inline. Open agents in workspace tabs. For transcript jumps, load history if needed, find the exact `data-activity-id`, open the disclosure and highlight it. Indicate pending jumps on the row. Cancel on a newer action or session change.
- Follow focused rows into Earlier, or move to the next neighbour. Keep actions in tab order after the row.
- Show Stop over the trailing value on hover or keyboard focus when available. Recovered commands keep their transcript title and output without Stop.
- Offer Full output beside Stop and in the background command menu until its transcript row appears. Keep the dialog mounted at section level across moves to Earlier.
