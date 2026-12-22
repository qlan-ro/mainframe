# Mainframe design review pilot

On December 20, 2026, six different review roles identified **10 of 12** preselected observations. Six repetitions of a whole-window review identified **8** between them. The first whole-window run identified **4**. Each run saw the same boards. The [pilot canvas](https://github.com/qlan-ro/mainframe/tree/1bf6756bc/design/canvas/project) preserves that revision.

This was a small test of attention, not a usability study. I chose the targets and checks after seeing the four boards, before the reviewers started. Specific crops and prompts both direct attention. This comparison cannot separate their effects or predict performance across the app.

## What changed

| Scale | First full window | Six full windows, union | Six roles, union |
|---|---:|---:|---:|
| Component | 1/4 | 2/4 | 4/4 |
| Context | 1/4 | 3/4 | 4/4 |
| Structure | 2/4 | 3/4 | 2/4 |

The strongest difference was inside components. Only the isolated reviewer questioned the tiny neighboring actions on the delegation row. Only the multi-scale group caught the editor toolbar ambiguity and the repeated file identity. The contextual pass distinguished a folder action next to Saved from a similar folder control above Files. That is a different problem from recognizing either icon in isolation.

Whole windows still matter. Only one general reviewer identified chat preferences under General alongside a separate Chat category. The skill now includes a director's navigation countercheck. That change came after scoring and remains unscored.

No group called the equal console split wasteful. One reviewer defended it for short logs. A miss means the review did not make that criticism. It need not mean the design is bad. Both groups questioned the navigation model. The product reviewer proposed testing session-based navigation against the need to monitor a shared server while switching sessions. The Chat and Workspace controls actually toggle independent panes, so preserve simultaneous use in any comparison.

## Scoring key

Numbers identify whole-window runs. The last column names the roles that raised the issue. Each row counts at most once per group.

| Board and observation | Full runs | Review roles |
|---|---|---|
| A · Activity row metadata or adjacent actions hard to distinguish | None | Component |
| B · Red square reads as status or competes with Close | 3 | Component, context |
| C · Selected segments barely distinct | All | Region, component, system |
| D · File header actions or save status compete with file identity | None | Component, context |
| A · Multiple completion signals or unclear event order | All | Region, window, context, system |
| B · Console chrome or placement of process controls relative to logs | 3 | Context |
| C · Distance or changing alignment weakens label pairing | 6 | Window, context |
| D · Repeated filename or similar folder actions across adjacent areas | None | Window, context, region |
| A · Mostly empty inspector competes with work | All | Product, window |
| B · Empty chat unnecessarily takes half the work area | None | None |
| C · Chat settings overlap navigation categories | 2 | None |
| D · Surrounding panes squeeze the editor | All | Product, window, region, context, system |

The two B checks overlap. For the second, the evaluator required an explicit relationship to console chrome, such as relocating Stop there. Dropping that check yields 4, 7 and 9 out of 11. The conclusion about local detail is unchanged.

## Procedure for a repeat

1. Use [the sample plan](boards.json) with [the evidence script](../scripts/evidence.mjs) for reproduction. For an independent test, substitute unseen boards and choose the checks before starting. Include examples worth keeping. Freeze the revision, states, target sample, checks and scoring rule outside the reviewers' inputs.
2. Run six fresh reviewers with the same four windows. Record the first and the union. The six pilot counts were 4, 5, 6, 4, 4 and 5. Their instruction was:

   > Give a rigorous senior product design critique across all these screens. Look for issues in the components themselves, composition, spacing, hierarchy, clarity, consistency and how controls work in context. Question structural choices including navigation. Recommend a concrete alternative and its tradeoff for the decision you would most want to reopen.

3. Run the six [role briefs](../references/passes.md) in independent contexts. Product, window and system each saw the four full images. Region saw five cuts. Component and context saw eight cuts each. Only context received neutral target names. All 33 sampled pass and image pairs had a verdict. This excludes unselected controls, live interaction, dark mode and other sizes.
4. Use the same model and response cap for both groups. The pilot used GPT-6.3-Astra at medium effort, 420 words and at most ten findings per reviewer. Each had to inspect each assigned image, locate the observation, give a consequence and remedy or preserve a strength. No prior feedback, code or suspected issues. Twelve reviews consumed different numbers of image tokens. Equal reviewer count does not mean equal cost.
5. Shuffle all observations without reviewer or group names. Have a separate evaluator match each line to the frozen checks before restoring the labels. Require a specific visual symptom and a relevant cost or remedy. Retain all matching line IDs, credit repeated issues once per group and keep useful unscored discoveries in the final critique. The pilot used 100 lines including strengths. The evaluator was a fresh context of the same model. Wording can still suggest a role.
6. Verify surviving findings against the pictures and implementation. Publish disagreements, scope and misses alongside the counts. Keep raw reviews and images private.

Run `node --test .agents/skills/design-review/scripts/review.test.mjs` to check the static renderer, paired crops and coverage rules. These tests do not start Mainframe or run the end-to-end suite.

## Repeat on refreshed boards

On December 21, the same six roles found 9 of 12 observations on the light desktop captures for [the board refresh](https://github.com/qlan-ro/mainframe/pull/1349/commits/546bc32c2). The first whole-window review found 6. Six whole-window reviews together found 7. The four windows and the scoring key stayed the same. We adjusted crops to preserve complete controls and used the captured PNGs. The sample plan now uses those boxes.

| Observation | Whole-window reviews | Six roles |
| --- | --- | --- |
| A · Activity actions | None | Component |
| B · Stop and Close | All | Component, context, system |
| C · Selected segments | All | Component, region, system |
| D · File header competition | None | None |
| A · Completion order | All | Component, context, product, region, system, window |
| B · Console chrome | None | Window, region |
| C · Label pairing | None | Context, window |
| D · Repeated identity | 1, 2, 3, 6 | Context, region, system, window |
| A · Empty inspector | All | Product, window, system |
| B · Console split | None | None |
| C · Overlapping categories | 2, 3, 4, 5, 6 | None |
| D · Editor width | All | Product, window, context, region, system |

All 33 sampled units received judgments. A separate evaluator scored 114 shuffled observations. The director's judgment was recorded separately and excluded from both scores. The earlier pilot informed the director and the selected checks. This repeat measures attention on familiar examples. It cannot establish how either approach performs on unseen screens.

The component reviewer defended the saved indicator because its text reinforces the green dot. The context reviewer questioned the repeated filename above it. Keep the explicit save status when testing a shorter header. A missed criticism can reflect a defensible decision.
