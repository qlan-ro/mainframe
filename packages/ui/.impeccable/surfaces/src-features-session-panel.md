---
version: 1
slug: "src-features-session-panel"
primary_target: "src/features/session-panel"
related_targets: []
---

# Session panel

Lead with live Activity. Keep finished work under Earlier, with kind icons and trailing status in both groups. The Sections menu controls visibility per viewer. A list with nothing in it stays away, except that Project tasks keeps New task. Before the first message only the project's own sections can show. Worktree, branch and changes belong below the composer.

- Session and Files share one grey column of 300 px at the window's right edge. One button there opens the side used last. The column has its own place while each pane beside it keeps 480 px. Otherwise it slides over the edge and leaves on Escape, a press outside or an opened file.
- A chat without a project has no Session side until it has something of its own. The person's global memory file doesn't count.
- While Session shows Activity, the list of running work above the message box stays away, unless a request waits there.
- Until Activity, Skills or Project tasks has its first answer, show a loading line. If it fails, show the error with Retry. Leave out Earlier’s counts until every task was read.
- Project tasks lists what is still open: the shared tasks first, each with its assignee, then the person's own with their number.
- ⌘I toggles the panel and focuses its first action. Up and Down move through controls.
- Activity starts unfolded and remembers its disclosure state. When folded, show the items that need attention or the newest running one. Its header counts what runs, waits (queued or scheduled) and failed. Put running agents into one unfolded group, and finished ones into one folded group under Earlier. Agents from one message stay in the first group until the last finishes.
- Workflows and agent groups expand inline. Open agents in workspace tabs. For transcript jumps, load history if needed, find the exact `data-activity-id`, open the disclosure and highlight it. Indicate pending jumps on the row. Cancel on a newer action or session change.
- Follow focused rows into Earlier, or move to the next neighbour. Keep actions in tab order after the row.
- Show Stop over the trailing value on hover or keyboard focus when available. Recovered commands keep their transcript title and output without Stop.
- On Claude, a background shell, agent or workflow offers Stop only while the daemon advertises a stop for it on this window's connection. The row says Stopped only once the work is seen to end. A stop the daemon accepted without an end within 10 seconds offers Stop again with no success toast. Foreground work the daemon keeps off ACP still stops through its kill route. Work with no current stop shows none.
- The Plan section shows the session's latest step list from any provider that reports one, and the running step uses the provider's in-progress wording when it sends one. A plan-mode proposal stays on its approval card.
- Offer Full output beside Stop and in the background command menu until its transcript row appears. Keep the dialog mounted at section level across moves to Earlier. It opens at the end, reads again while the command runs and says so, and stays put once the reader scrolls up.
- A click on a stopped Launch row starts it. A failed launch opens its console, which says why it could not start, and has a separate Restart arrow. Reveal idle launch arrows on hover and focus. A click on a live one, starting or running, opens its console: its workspace tab, with the console drawer open for a preview. It never stops the process. Stop is the row’s own button, over the status on hover or keyboard focus, and hands the focus back to the row once the process ends.
- Before the first message, Launch lists the configurations of the picked folder and starts none.
- Without a launch file, Launch lists what the project’s own files start: the `dev` or `start` script of each package, Storybook and the compose services, with the folder or file in grey after the name. “All N scripts…” unfolds the rest, and a small line names the files. Reading them starts nothing.
- Once a project is known to have no launch file, script or compose service, Launch stays away. The workspace’s empty card and + menu offer Set up launch configurations, which puts `/launch-config` at the start of the composer, before any typed text, and sends nothing. They list the same configurations as Launch and follow the same rules, except that the + menu starts failed launches and shows no Stop.
- Fade names that do not fit and give the whole name in a tooltip. File attachments keep their extension tiles, each focusable and named by its file.
