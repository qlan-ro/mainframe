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
| Defined | 2315 |
| Referenced | 614 |
| Unused | 1701 |
| Dead selectors | 20 |

## Dead selectors

- `chat-plan-gate` — referenced by: chat.spec.ts, gates.spec.ts, plan-clear-context.spec.ts, tool-cards-history.spec.ts, tool-cards.spec.ts
- `delegation-group` — referenced by: bots.spec.ts
- `delegation-manual` — referenced by: bots.spec.ts
- `markdown-source-toggle` — referenced by: editor.spec.ts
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
- `viewer-csv-find` — referenced by: viewers.spec.ts
- `viewer-svg-preview-toggle` — referenced by: viewers.spec.ts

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
| directory-picker.spec.ts | 58 | 0 |
| editor-comments-review.spec.ts | 48 | 0 |
| editor-diff.spec.ts | 30 | 0 |
| editor.spec.ts | 41 | 4 |
| facade-protocol-partial.spec.ts | 0 | 0 |
| facade-protocol-streaming.spec.ts | 0 | 0 |
| facade-protocol-support.ts | 0 | 0 |
| facade-protocol.spec.ts | 0 | 0 |
| facade-queued-prompt.spec.ts | 0 | 0 |
| facade-reconnect-mid-stream.spec.ts | 1 | 0 |
| facade-streaming-segments.spec.ts | 0 | 0 |
| files-tree.spec.ts | 48 | 0 |
| find-in-files.spec.ts | 19 | 0 |
| focus-line.spec.ts | 6 | 0 |
| fork-from-message.spec.ts | 22 | 0 |
| gates.spec.ts | 119 | 1 |
| git-branch.spec.ts | 80 | 0 |
| global-setup.ts | 0 | 0 |
| hand-off.spec.ts | 21 | 0 |
| headless-chat.ts | 0 | 0 |
| history-paint.ts | 6 | 0 |
| history-performance-wire.ts | 0 | 0 |
| history-performance.ts | 13 | 0 |
| home.spec.ts | 14 | 0 |
| layout.spec.ts | 38 | 0 |
| live-adapter.spec.ts | 1 | 0 |
| mcp-delegate.spec.ts | 23 | 0 |
| menus.ts | 0 | 0 |
| model-picker.ts | 2 | 0 |
| navigation.ts | 6 | 0 |
| new-session-prefill.spec.ts | 18 | 0 |
| overlay-scrollbars.spec.ts | 8 | 0 |
| page-objects.ts | 21 | 0 |
| pages.ts | 5 | 0 |
| personal-workers.spec.ts | 30 | 0 |
| plan-clear-context.spec.ts | 6 | 1 |
| port-guard.ts | 0 | 0 |
| preview.spec.ts | 35 | 0 |
| project-page.spec.ts | 12 | 1 |
| projects.ts | 11 | 0 |
| provider-switch.spec.ts | 7 | 0 |
| raw-ws-client.ts | 0 | 0 |
| recent-chats.spec.ts | 7 | 0 |
| review-panel.spec.ts | 62 | 0 |
| selection-hold.spec.ts | 11 | 0 |
| session-panel-jumps.spec.ts | 10 | 0 |
| session-panel.spec.ts | 98 | 0 |
| session-panel.ts | 1 | 0 |
| sessions-draft-empty.spec.ts | 24 | 0 |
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
| sidebar-view.spec.ts | 34 | 0 |
| spotlight.spec.ts | 38 | 2 |
| stress-matrix.spec.ts | 12 | 0 |
| tasks-projects.spec.ts | 19 | 1 |
| tasks.spec.ts | 166 | 12 |
| testids.ts | 0 | 0 |
| title-bar.spec.ts | 19 | 0 |
| todos.ts | 0 | 0 |
| tool-cards-history.spec.ts | 12 | 2 |
| tool-cards.spec.ts | 60 | 1 |
| transcript-turn.spec.ts | 27 | 0 |
| transcript-work.spec.ts | 15 | 0 |
| transcript.spec.ts | 4 | 0 |
| transcript.ts | 0 | 0 |
| viewers.spec.ts | 52 | 3 |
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
| workspace-surface.spec.ts | 47 | 0 |
| ws-control.ts | 0 | 0 |

## Untested surfaces, ranked

| Surface | Defined | Unused |
|---|---|---|
| chat | 309 | 199 |
| composer | 153 | 105 |
| automations | 101 | 90 |
| artifact | 89 | 89 |
| project | 104 | 82 |
| cloud | 80 | 80 |
| tasks | 122 | 80 |
| shared | 61 | 61 |
| bot | 58 | 53 |
| worker | 51 | 48 |
| session | 82 | 44 |
| voice | 42 | 42 |
| settings | 53 | 34 |
| credentials | 33 | 33 |
| run | 34 | 32 |
| sessions | 86 | 30 |
| workspace | 58 | 29 |
| hand | 37 | 27 |
| skills | 27 | 27 |
| approval | 23 | 23 |
| published | 23 | 23 |
| review | 34 | 18 |
| computer | 17 | 17 |
| editor | 34 | 17 |
| external | 18 | 17 |
| share | 15 | 15 |
| url | 15 | 15 |
| title | 17 | 13 |
| take | 12 | 12 |
| viewer | 24 | 12 |
| cleanup | 11 | 11 |
| coordinator | 12 | 11 |
| placement | 11 | 11 |
| consult | 10 | 10 |
| directory | 22 | 9 |
| git | 40 | 9 |
| remote | 9 | 9 |
| search | 16 | 9 |
| html | 9 | 8 |
| device | 7 | 7 |
| image | 9 | 7 |
| my | 9 | 7 |
| sidebar | 25 | 7 |
| daemon | 21 | 6 |
| files | 12 | 6 |
| handoff | 6 | 6 |
| offer | 6 | 6 |
| task | 6 | 6 |
| credential | 5 | 5 |
| embed | 5 | 5 |
| preview | 15 | 5 |
| request | 5 | 5 |
| terminal | 5 | 5 |
| toast | 5 | 5 |
| account | 5 | 4 |
| advisor | 5 | 4 |
| automation | 4 | 4 |
| csv | 4 | 4 |
| error | 4 | 4 |
| file | 15 | 4 |
| instruction | 4 | 4 |
| mac | 4 | 4 |
| move | 4 | 4 |
| named | 8 | 4 |
| overview | 4 | 4 |
| provider | 4 | 4 |
| restart | 4 | 4 |
| tool | 8 | 4 |
| trusted | 4 | 4 |
| bots | 3 | 3 |
| content | 3 | 3 |
| draft | 3 | 3 |
| gate | 3 | 3 |
| output | 3 | 3 |
| pairing | 4 | 3 |
| pasted | 3 | 3 |
| setup | 3 | 3 |
| shortcuts | 3 | 3 |
| tunnel | 3 | 3 |
| app | 2 | 2 |
| comment | 2 | 2 |
| dialog | 2 | 2 |
| diff | 5 | 2 |
| home | 3 | 2 |
| idle | 2 | 2 |
| launch | 2 | 2 |
| markdown | 3 | 2 |
| md | 2 | 2 |
| news | 2 | 2 |
| reading | 2 | 2 |
| save | 2 | 2 |
| smart | 2 | 2 |
| tour | 3 | 2 |
| unsaved | 2 | 2 |
| usage | 2 | 2 |
| welcome | 6 | 2 |
| assigned | 1 | 1 |
| away | 1 | 1 |
| capture | 1 | 1 |
| column | 1 | 1 |
| confirm | 1 | 1 |
| delete | 1 | 1 |
| discard | 1 | 1 |
| fork | 1 | 1 |
| hide | 1 | 1 |
| knowledge | 1 | 1 |
| linked | 1 | 1 |
| menu | 1 | 1 |
| needs | 2 | 1 |
| new | 1 | 1 |
| permission | 1 | 1 |
| picked | 1 | 1 |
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
| tab | 3 | 1 |
| thread | 3 | 1 |
| transcript | 1 | 1 |
| trigger | 1 | 1 |
| unlink | 1 | 1 |
| user | 1 | 1 |
| versions | 1 | 1 |
| view | 1 | 1 |
| web | 3 | 1 |
| delegation | 1 | 0 |
| find | 1 | 0 |
| import | 1 | 0 |
| main | 2 | 0 |
| message | 1 | 0 |
| page | 3 | 0 |
| plan | 1 | 0 |
| quick | 1 | 0 |
| read | 1 | 0 |
| restore | 1 | 0 |
| right | 3 | 0 |
| surf | 1 | 0 |
| surface | 1 | 0 |
| today | 1 | 0 |
