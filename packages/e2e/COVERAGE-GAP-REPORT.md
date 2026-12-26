# e2e — test-id coverage gap report

_Generated 2026-12-14. Source: packages/ui/src data-testids and
packages/e2e/{tests-tauri,helpers,fixtures} references. Method: same diff as UNUSED-TESTIDS.md,
read in both directions._

> "Unused" means the test-id string isn't referenced in a Playwright locator or passed as a bare
> string to a helper. Some of these elements ARE exercised via role/text locators (e.g. permission
> buttons via getByRole), so this lists selector gaps, not necessarily untested behavior. `${…}`
> marks templated id families.

## Summary

| Metric | Count |
|---|---|
| Defined | 2269 |
| Referenced | 641 |
| Unused | 1628 |
| Dead selectors | 22 |

## Dead selectors

- `chat-plan-gate` — referenced by: chat.spec.ts, gates.spec.ts, plan-clear-context.spec.ts, tool-cards-history.spec.ts, tool-cards.spec.ts
- `delegation-group` — referenced by: bots.spec.ts
- `delegation-manual` — referenced by: bots.spec.ts
- `find-in-path-empty` — referenced by: find-in-path.spec.ts
- `find-in-path-hint` — referenced by: find-in-path.spec.ts
- `find-in-path-idle-hint` — referenced by: find-in-path.spec.ts
- `my-work-add` — referenced by: home.spec.ts
- `my-work-add-title` — referenced by: home.spec.ts
- `probe-input` — referenced by: windowed-history-measurement.spec.ts
- `probe-row` — referenced by: windowed-history-measurement.spec.ts
- `search-palette-file-row-${…}` — referenced by: spotlight.spec.ts
- `tasks-edit-priority-${…}` — referenced by: tasks.spec.ts
- `tasks-edit-priority-critical` — referenced by: tasks.spec.ts
- `tasks-edit-priority-high` — referenced by: tasks.spec.ts
- `tasks-edit-priority-low` — referenced by: tasks.spec.ts
- `tasks-edit-status-in_progress` — referenced by: tasks.spec.ts
- `tasks-filter-opt-critical` — referenced by: tasks.spec.ts
- `tasks-filter-priority` — referenced by: tasks.spec.ts
- `tasks-filter-remove-priority` — referenced by: tasks.spec.ts
- `tasks-filter-remove-project` — referenced by: project-page.spec.ts, tasks-projects.spec.ts
- `tasks-sort-number-asc` — referenced by: tasks.spec.ts
- `tasks-sort-priority-asc` — referenced by: tasks.spec.ts

## Per-spec health

| Spec | Live | Dead |
|---|---|---|
| activity.ts | 1 | 0 |
| app-tauri.ts | 0 | 0 |
| automations-library.spec.ts | 24 | 0 |
| bots.spec.ts | 28 | 3 |
| chat.spec.ts | 24 | 5 |
| chats.ts | 0 | 0 |
| composer-advanced.spec.ts | 75 | 0 |
| composer-catalog.spec.ts | 2 | 0 |
| composer-providers.spec.ts | 15 | 0 |
| composer.spec.ts | 72 | 0 |
| daemon.ts | 0 | 0 |
| directory-picker.spec.ts | 57 | 0 |
| editor-comments-review.spec.ts | 53 | 0 |
| editor-diff.spec.ts | 31 | 0 |
| editor.spec.ts | 45 | 0 |
| facade-protocol-partial.spec.ts | 0 | 0 |
| facade-protocol-streaming.spec.ts | 0 | 0 |
| facade-protocol-support.ts | 0 | 0 |
| facade-protocol.spec.ts | 0 | 0 |
| facade-queued-prompt.spec.ts | 0 | 0 |
| facade-reconnect-mid-stream.spec.ts | 1 | 0 |
| facade-streaming-segments.spec.ts | 0 | 0 |
| files-tree.spec.ts | 53 | 0 |
| find-in-path.spec.ts | 50 | 5 |
| focus-line.spec.ts | 5 | 0 |
| fork-from-message.spec.ts | 22 | 0 |
| gates.spec.ts | 118 | 1 |
| git-branch.spec.ts | 80 | 0 |
| global-setup.ts | 0 | 0 |
| hand-off.spec.ts | 21 | 0 |
| headless-chat.ts | 0 | 0 |
| history-paint.ts | 6 | 0 |
| history-performance-wire.ts | 0 | 0 |
| history-performance.ts | 13 | 0 |
| home.spec.ts | 10 | 3 |
| layout.spec.ts | 38 | 0 |
| live-adapter.spec.ts | 1 | 0 |
| mcp-delegate.spec.ts | 24 | 0 |
| menus.ts | 0 | 0 |
| model-picker.ts | 2 | 0 |
| navigation.ts | 6 | 0 |
| new-session-prefill.spec.ts | 18 | 0 |
| overlay-scrollbars.spec.ts | 8 | 0 |
| page-objects.ts | 19 | 0 |
| pages.ts | 7 | 0 |
| personal-workers.spec.ts | 30 | 0 |
| plan-clear-context.spec.ts | 6 | 1 |
| port-guard.ts | 0 | 0 |
| preview.spec.ts | 38 | 0 |
| project-page.spec.ts | 9 | 1 |
| projects.ts | 11 | 0 |
| provider-switch.spec.ts | 7 | 0 |
| raw-ws-client.ts | 0 | 0 |
| recent-chats.spec.ts | 7 | 0 |
| review-panel.spec.ts | 67 | 0 |
| selection-hold.spec.ts | 11 | 0 |
| session-panel-jumps.spec.ts | 10 | 0 |
| session-panel.spec.ts | 126 | 0 |
| session-panel.ts | 1 | 0 |
| sessions-draft-empty.spec.ts | 22 | 0 |
| sessions-draft-helpers.ts | 11 | 0 |
| sessions-draft-navigation.spec.ts | 13 | 0 |
| sessions-draft.spec.ts | 18 | 0 |
| sessions-list.spec.ts | 23 | 0 |
| sessions-rows.spec.ts | 34 | 0 |
| sessions-tags.spec.ts | 48 | 0 |
| sessions.spec.ts | 50 | 0 |
| settings-providers.spec.ts | 36 | 0 |
| settings.spec.ts | 30 | 0 |
| settings.ts | 5 | 0 |
| setup.ts | 2 | 0 |
| sidebar-chrome.spec.ts | 17 | 0 |
| sidebar-view.spec.ts | 32 | 0 |
| spotlight.spec.ts | 38 | 2 |
| stress-matrix.spec.ts | 12 | 0 |
| tasks-projects.spec.ts | 19 | 1 |
| tasks.spec.ts | 163 | 12 |
| testids.ts | 0 | 0 |
| title-bar.spec.ts | 19 | 0 |
| todos.ts | 0 | 0 |
| tool-cards-history.spec.ts | 12 | 2 |
| tool-cards.spec.ts | 60 | 1 |
| transcript-work.spec.ts | 15 | 0 |
| transcript.spec.ts | 31 | 0 |
| transcript.ts | 0 | 0 |
| viewers.spec.ts | 58 | 0 |
| wait.ts | 3 | 0 |
| window-states.spec.ts | 6 | 0 |
| windowed-history-lifecycle.spec.ts | 28 | 0 |
| windowed-history-long.spec.ts | 20 | 0 |
| windowed-history-measurement.spec.ts | 4 | 7 |
| windowed-history-performance.spec.ts | 0 | 0 |
| windowed-history-protocol.spec.ts | 0 | 0 |
| windowed-history.spec.ts | 24 | 0 |
| windowed-history.ts | 0 | 0 |
| windowed-history.ts | 0 | 0 |
| workers.ts | 17 | 0 |
| workspace-chats.spec.ts | 23 | 0 |
| workspace-surface.spec.ts | 46 | 0 |
| ws-control.ts | 0 | 0 |

## Untested surfaces, ranked

| Surface | Defined | Unused |
|---|---|---|
| chat | 290 | 180 |
| automations | 104 | 93 |
| composer | 142 | 92 |
| artifact | 89 | 89 |
| project | 108 | 85 |
| cloud | 78 | 78 |
| tasks | 118 | 76 |
| shared | 61 | 61 |
| bot | 59 | 54 |
| worker | 49 | 46 |
| session | 93 | 45 |
| voice | 39 | 39 |
| credentials | 33 | 33 |
| settings | 52 | 33 |
| run | 31 | 29 |
| workspace | 58 | 28 |
| sessions | 83 | 26 |
| hand | 35 | 25 |
| skills | 24 | 24 |
| approval | 23 | 23 |
| published | 23 | 23 |
| computer | 17 | 17 |
| external | 18 | 17 |
| url | 16 | 16 |
| share | 15 | 15 |
| review | 32 | 14 |
| title | 17 | 13 |
| cleanup | 12 | 12 |
| editor | 32 | 12 |
| take | 12 | 12 |
| image | 13 | 11 |
| placement | 11 | 11 |
| viewer | 31 | 11 |
| consult | 10 | 10 |
| coordinator | 10 | 9 |
| git | 40 | 9 |
| remote | 9 | 9 |
| search | 16 | 9 |
| directory | 22 | 8 |
| html | 8 | 8 |
| device | 7 | 7 |
| preview | 20 | 7 |
| sidebar | 25 | 7 |
| daemon | 21 | 6 |
| files | 8 | 6 |
| handoff | 6 | 6 |
| my | 7 | 6 |
| offer | 6 | 6 |
| credential | 5 | 5 |
| csv | 5 | 5 |
| request | 5 | 5 |
| task | 5 | 5 |
| toast | 5 | 5 |
| account | 5 | 4 |
| advisor | 5 | 4 |
| automation | 4 | 4 |
| error | 4 | 4 |
| file | 16 | 4 |
| instruction | 4 | 4 |
| mac | 4 | 4 |
| move | 4 | 4 |
| overview | 4 | 4 |
| provider | 4 | 4 |
| tool | 8 | 4 |
| trusted | 4 | 4 |
| bots | 3 | 3 |
| content | 3 | 3 |
| draft | 3 | 3 |
| gate | 3 | 3 |
| named | 7 | 3 |
| pasted | 3 | 3 |
| setup | 3 | 3 |
| shortcuts | 3 | 3 |
| terminal | 3 | 3 |
| tunnel | 3 | 3 |
| app | 2 | 2 |
| comment | 2 | 2 |
| dialog | 2 | 2 |
| home | 3 | 2 |
| idle | 2 | 2 |
| launch | 2 | 2 |
| md | 2 | 2 |
| news | 2 | 2 |
| page | 3 | 2 |
| pairing | 3 | 2 |
| reading | 2 | 2 |
| save | 2 | 2 |
| smart | 2 | 2 |
| tour | 3 | 2 |
| unsaved | 2 | 2 |
| usage | 2 | 2 |
| welcome | 6 | 2 |
| assigned | 1 | 1 |
| away | 1 | 1 |
| column | 1 | 1 |
| confirm | 1 | 1 |
| delete | 1 | 1 |
| discard | 1 | 1 |
| embed | 1 | 1 |
| find | 6 | 1 |
| fork | 1 | 1 |
| hide | 1 | 1 |
| knowledge | 1 | 1 |
| linked | 1 | 1 |
| markdown | 4 | 1 |
| menu | 1 | 1 |
| needs | 2 | 1 |
| new | 1 | 1 |
| permission | 1 | 1 |
| picker | 1 | 1 |
| plaintext | 1 | 1 |
| publish | 1 | 1 |
| remove | 1 | 1 |
| retry | 1 | 1 |
| saved | 1 | 1 |
| show | 2 | 1 |
| side | 5 | 1 |
| start | 1 | 1 |
| step | 1 | 1 |
| thread | 3 | 1 |
| transcript | 1 | 1 |
| trigger | 1 | 1 |
| unlink | 1 | 1 |
| user | 1 | 1 |
| versions | 1 | 1 |
| view | 1 | 1 |
| web | 3 | 1 |
| delegation | 1 | 0 |
| diff | 4 | 0 |
| import | 1 | 0 |
| main | 2 | 0 |
| message | 1 | 0 |
| plan | 1 | 0 |
| quick | 1 | 0 |
| read | 1 | 0 |
| restore | 1 | 0 |
| surf | 1 | 0 |
| surface | 1 | 0 |
| today | 1 | 0 |
