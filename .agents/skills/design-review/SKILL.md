---
name: design-review
description: Critique Mainframe design boards, screenshots or rendered flows across product structure, whole windows, regions, isolated controls, neighboring components and recurring patterns. Use for visual judgment, architecture challenges and read-only design reviews.
---

# Mainframe design review

Start with the user's task and the rendered result. A control can be excellent in isolation and harmful beside another one. A well-composed window can hide an unusable control. Make both judgments independently.

## Scope and evidence

1. Name the task, selected states, source revision, platform and open design questions. Read the [agent rules](../../../docs/guides/agent-rules.md). Treat the review as read-only. Work from supplied images or [existing boards](../../../design/areas.json). Never drive the installed app or start the capture suite. State when the board may lag the shipped UI.
2. Inventory the visible regions and controls **before** assigning reviews. Group identical instances only when state, size and neighbors agree. Include quiet controls, apparently good examples and visible failures. For a sample, record which parts are excluded. For a full audit, paginate until every in-scope unit has a verdict or an explicit gap.
3. [Prepare evidence](references/evidence.md). Assign stable IDs. Include the whole window, each selected region, and a tight crop plus a wider crop of each target in the exact same state. Keep nearby affordances intact. Inspect the crops for accidental cutoffs. Compare narrow, populated, empty and active states when available. Never invent them.

## Set the design director's standard

Critique the work to the standard of a top 1% product designer with 20 years of studying and practicing UI and UX design. Take responsibility for what ships. With independent reviewers, before reading their findings, look at the rendered design yourself and write down your first judgment. What should the person notice first? What actually draws the eye? Which design decision would you challenge even if every component were perfectly executed?

## Run independent passes

Use separate blind reviewers for the [six roles](references/passes.md) when delegation is authorized and available. Follow the host's orchestration rules and budget. Give each a fresh context, no parent history, just the common brief, one role and its assigned images. With Mainframe use bounded review tasks, wait for their evidence and do the synthesis yourself. No nested delegation. Keep suspicions, examples of defects, implementation notes, other findings and benchmarks out of their inputs.

| Pass | Evidence to send |
| --- | --- |
| Product | Whole screens and task transitions, with capabilities that must survive a redesign |
| Window | Unannotated full windows |
| Region | Region crops, one coherent area per image |
| Component | Tight crops only, at native size, one verdict per ID |
| Context | Matching neighborhoods with neutral target names |
| System | Comparable states from different screens, grouped by function |

Batch by role. Split crowded batches before a reviewer has to skim. Never send the component reviewer the full screen as a hint. Never count a window verdict as a component review. For a single target with no journey or peers, report the missing comparisons. If agents are unavailable, write down separate passes in order from tight crop to context, region, window, product and system. In that fallback, record the director’s first window judgment after the component and context checks. Disclose the loss of independence.

## Reconcile as design director

- Revisit your first judgment. Look for evidence that could overturn it, including details the reviewers caught in isolation. Decide what you would ship, what you would change first and why. Defend a successful choice even when the user or most reviewers dislike it.
- Record each verdict against its evidence ID before combining. Fill omissions or mark them unreviewed. Preserve a well-supported finding from one reviewer even if five missed it. Collapse duplicate causes and keep distinct local and contextual failures separate.
- Compare each pair. A label supplied by the surrounding row may resolve ambiguity in a crop. A clear control may acquire a misleading neighbor. Preserve a control that actually needs a boundary. Reject crop artifacts and unsupported claims.
- Run the [director's countercheck](references/passes.md#directors-countercheck). Now check the [design system](../mainframe-design-system/SKILL.md), relevant brief, implementation and user constraints. Verify behavior separately. A documented pattern is open to challenge. If it consistently harms the task, state which decision should change and what capability a replacement must preserve.
- Test the strongest structural criticism against a smaller fix and a materially different layout. Give the downside of each and a scenario that would change the recommendation. Keeping the current design is valid.
- Use measurements and automated scans as corroboration. A clean scan proves little about visual composition.

## Deliver

Lead with the decision that most improves the task. For each material finding, give the image ID and location, what the person sees, consequence, alternative and tradeoff. Separate visible facts, judgments and behavior requiring validation. Include strengths, dissent that matters, and the next comparison worth running.

Report coverage by unit and pass using [the ledger](references/evidence.md#coverage). Distinguish sampled boards from the whole product. Never call something tested because it appeared in an image. Stop at critique unless the user asked for implementation.
