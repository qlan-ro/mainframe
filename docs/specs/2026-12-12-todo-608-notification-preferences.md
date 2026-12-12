# #608 Control worktree offers and delegated-chat notifications independently

## Problem

Notifications lists Worktree Switch as “Also as a toast” with no way to change it. Turning off Task Complete still leaves a toast for each delegated chat that finishes.

## Behavior

Desktop Settings → Notifications gets two independent switches. Both default on, take effect immediately across projects on this profile and survive restart.

- **Worktree offers** replaces the fixed Worktree Switch row under In-app requests. “Show a toast when you can switch a session to a new worktree.” Turning it off hides current and incoming offers. Turning it back on shows each still-pending offer once.
- **Delegated chat results** sits beside Task Complete under Chat. “Show a toast when a delegated chat finishes, fails or stops. Delivery problems still appear.” Turning it off silences future results. Already visible results expire normally.

## Not Included

- **declined** Global mute, per-outcome controls and changes to other notification preferences.
- **platform** Mobile, push and operating system notifications stay unchanged.

## Edge cases

- Hiding an offer never chooses Stay here or Switch session. An accepted switch can still be restarting while its offer remains pending. Keep progress visible until success or failure.
- A failed child produces a routine Failed toast. A stalled result needs attention even if the child succeeded. Show the delivery warning for any outcome, including one already muted. Resolving the stall never triggers a second result notification.

## Acceptance criteria

1. On a fresh profile and one with only saved permission choices, both switches start on. Save each of the four combinations, restart and verify both values and the original permission choices.
2. With a grouped permission and worktree offer, mute offers. The permission remains answerable. Add another offer and resolve one while muted. Re-enable offers and verify only the pending one returns, with Switch session disabled while busy.
3. Mute during a switch. Verify restart progress and Session switched worktree still appear on success. Failed switch and dismissal attempts still report their errors and leave unresolved offers available on re-enable.
4. With Task Complete off and results on, each new eligible child shows one toast. Completed shows Done, failed shows Failed, cancelled and interrupted show Stopped. Existing history and hidden automation chats stay silent.
5. With Task Complete on and results off, finish each outcome. Verify parent delivery and zero routine child toasts. Re-enable, refresh the session list and reopen the app. No muted result replays. A new completion appears once.
6. With both switches off, stall parent delivery. Verify Retry delivery and Dismiss work, queued and failed retries still warn, and a dismissed warning stays hidden until a new stall. Successful delivery clears the warning.

## Decisions

- **reversible** Store both choices locally with desktop in-app preferences so changing them leaves other channels alone.
- **reversible** Default each missing choice to on to preserve existing behavior on upgrade.
- **reversible** Restore pending offers because the user can still act on them. Keep switch feedback independent so the user knows whether the session moved.
- **reversible** Group all four terminal outcomes because each reports a finished task. Keep delivery recovery separate because the parent may still need the result.
- **reversible** Apply result changes from the next outcome and count muted results as seen so re-enabling never produces a backlog.

See the [Settings brief](../../packages/ui/.impeccable/surfaces/src-features-settings.md) and [design workflow](../../design/README.md).
