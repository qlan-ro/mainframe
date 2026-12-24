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
| Defined | 2022 |
| Referenced | 666 |
| Unused | 1356 |
| Dead selectors | 7 |

## Dead selectors

- `my-work-add` — referenced by: home.spec.ts
- `my-work-add-title` — referenced by: home.spec.ts
- `probe-input` — referenced by: windowed-history-measurement.spec.ts
- `probe-row` — referenced by: windowed-history-measurement.spec.ts
- `toast-action` — referenced by: testids.ts
- `toast-close` — referenced by: testids.ts
- `toast-details` — referenced by: testids.ts

## Per-spec health

| Spec | Live | Dead |
|---|---|---|
| app-tauri.ts | 0 | 0 |
| automations-library.spec.ts | 24 | 0 |
| bots.spec.ts | 27 | 0 |
| chat.spec.ts | 29 | 0 |
| chats.ts | 0 | 0 |
| composer-advanced.spec.ts | 89 | 0 |
| composer-catalog.spec.ts | 2 | 0 |
| composer-providers.spec.ts | 15 | 0 |
| composer.spec.ts | 71 | 0 |
| daemon.ts | 0 | 0 |
| directory-picker.spec.ts | 54 | 0 |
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
| files-tree.spec.ts | 49 | 0 |
| find-in-path.spec.ts | 55 | 0 |
| focus-line.spec.ts | 5 | 0 |
| fork-from-message.spec.ts | 21 | 0 |
| gates.spec.ts | 119 | 0 |
| git-branch.spec.ts | 86 | 0 |
| global-setup.ts | 0 | 0 |
| hand-off.spec.ts | 20 | 0 |
| headless-chat.ts | 0 | 0 |
| history-paint.ts | 6 | 0 |
| history-performance-wire.ts | 0 | 0 |
| history-performance.ts | 13 | 0 |
| home.spec.ts | 11 | 2 |
| layout.spec.ts | 37 | 0 |
| live-adapter.spec.ts | 1 | 0 |
| mcp-delegate.spec.ts | 24 | 0 |
| menus.ts | 0 | 0 |
| model-picker.ts | 2 | 0 |
| navigation.ts | 6 | 0 |
| new-session-prefill.spec.ts | 16 | 0 |
| overlay-scrollbars.spec.ts | 7 | 0 |
| page-objects.ts | 18 | 0 |
| pages.ts | 7 | 0 |
| personal-workers.spec.ts | 31 | 0 |
| plan-clear-context.spec.ts | 7 | 0 |
| port-guard.ts | 0 | 0 |
| preview.spec.ts | 49 | 0 |
| project-page.spec.ts | 12 | 0 |
| projects.ts | 11 | 0 |
| provider-switch.spec.ts | 7 | 0 |
| raw-ws-client.ts | 0 | 0 |
| recent-chats.spec.ts | 5 | 0 |
| review-panel.spec.ts | 69 | 0 |
| selection-hold.spec.ts | 11 | 0 |
| session-panel-jumps.spec.ts | 10 | 0 |
| session-panel.spec.ts | 128 | 0 |
| session-panel.ts | 1 | 0 |
| sessions-draft-empty.spec.ts | 24 | 0 |
| sessions-draft-helpers.ts | 11 | 0 |
| sessions-draft-navigation.spec.ts | 12 | 0 |
| sessions-draft.spec.ts | 18 | 0 |
| sessions-list.spec.ts | 23 | 0 |
| sessions-rows.spec.ts | 33 | 0 |
| sessions-tags.spec.ts | 46 | 0 |
| sessions.spec.ts | 50 | 0 |
| settings.spec.ts | 65 | 0 |
| setup.ts | 2 | 0 |
| sidebar-chrome.spec.ts | 17 | 0 |
| sidebar-view.spec.ts | 31 | 0 |
| spotlight.spec.ts | 40 | 0 |
| stress-matrix.spec.ts | 12 | 0 |
| tasks-projects.spec.ts | 18 | 0 |
| tasks.spec.ts | 160 | 0 |
| testids.ts | 0 | 3 |
| title-bar.spec.ts | 15 | 0 |
| todos.ts | 0 | 0 |
| tool-cards-history.spec.ts | 14 | 0 |
| tool-cards.spec.ts | 56 | 0 |
| transcript-work.spec.ts | 13 | 0 |
| transcript.spec.ts | 29 | 0 |
| transcript.ts | 0 | 0 |
| viewers.spec.ts | 55 | 0 |
| wait.ts | 3 | 0 |
| window-states.spec.ts | 26 | 0 |
| windowed-history-lifecycle.spec.ts | 26 | 0 |
| windowed-history-long.spec.ts | 18 | 0 |
| windowed-history-measurement.spec.ts | 4 | 7 |
| windowed-history-performance.spec.ts | 0 | 0 |
| windowed-history-protocol.spec.ts | 0 | 0 |
| windowed-history.spec.ts | 21 | 0 |
| windowed-history.ts | 0 | 0 |
| windowed-history.ts | 0 | 0 |
| workers.ts | 17 | 0 |
| workspace-chats.spec.ts | 23 | 0 |
| workspace-surface.spec.ts | 46 | 0 |
| ws-control.ts | 0 | 0 |

## Untested surfaces, ranked

| Surface | Defined | Unused |
|---|---|---|
| chat | 267 | 153 |
| automations | 96 | 85 |
| artifact | 83 | 83 |
| composer | 128 | 77 |
| cloud | 72 | 72 |
| project | 86 | 61 |
| shared | 55 | 55 |
| tasks | 99 | 54 |
| bot | 54 | 51 |
| worker | 45 | 42 |
| voice | 39 | 39 |
| settings | 52 | 32 |
| session | 78 | 31 |
| credentials | 30 | 30 |
| run | 30 | 29 |
| sessions | 88 | 26 |
| skills | 24 | 24 |
| workspace | 51 | 23 |
| published | 22 | 22 |
| approval | 21 | 21 |
| hand | 28 | 17 |
| preview | 33 | 15 |
| external | 15 | 14 |
| share | 14 | 14 |
| url | 14 | 14 |
| take | 12 | 12 |
| placement | 11 | 11 |
| review | 29 | 11 |
| editor | 32 | 10 |
| title | 14 | 10 |
| consult | 9 | 9 |
| coordinator | 10 | 9 |
| viewer | 27 | 9 |
| device | 7 | 7 |
| html | 7 | 7 |
| search | 15 | 7 |
| handoff | 6 | 6 |
| image | 8 | 6 |
| offer | 6 | 6 |
| remote | 6 | 6 |
| automation | 5 | 5 |
| daemon | 22 | 5 |
| git | 36 | 5 |
| my | 6 | 5 |
| toast | 5 | 5 |
| cleanup | 4 | 4 |
| error | 4 | 4 |
| mac | 4 | 4 |
| move | 4 | 4 |
| sidebar | 21 | 4 |
| tool | 8 | 4 |
| content | 3 | 3 |
| draft | 3 | 3 |
| file | 15 | 3 |
| gate | 3 | 3 |
| instruction | 3 | 3 |
| named | 6 | 3 |
| overview | 3 | 3 |
| setup | 3 | 3 |
| shortcuts | 3 | 3 |
| trusted | 3 | 3 |
| tunnel | 3 | 3 |
| app | 2 | 2 |
| credential | 2 | 2 |
| csv | 2 | 2 |
| directory | 14 | 2 |
| find | 10 | 2 |
| home | 3 | 2 |
| idle | 2 | 2 |
| md | 2 | 2 |
| news | 2 | 2 |
| page | 3 | 2 |
| pairing | 3 | 2 |
| pasted | 2 | 2 |
| reading | 2 | 2 |
| request | 2 | 2 |
| save | 2 | 2 |
| smart | 2 | 2 |
| task | 2 | 2 |
| usage | 2 | 2 |
| advisor | 2 | 1 |
| assigned | 1 | 1 |
| away | 1 | 1 |
| bots | 1 | 1 |
| column | 1 | 1 |
| confirm | 1 | 1 |
| dialog | 2 | 1 |
| discard | 1 | 1 |
| embed | 1 | 1 |
| hide | 1 | 1 |
| knowledge | 1 | 1 |
| linked | 1 | 1 |
| markdown | 4 | 1 |
| needs | 2 | 1 |
| new | 1 | 1 |
| permission | 1 | 1 |
| plaintext | 1 | 1 |
| retry | 1 | 1 |
| saved | 1 | 1 |
| show | 2 | 1 |
| side | 5 | 1 |
| step | 1 | 1 |
| thread | 3 | 1 |
| transcript | 1 | 1 |
| trigger | 1 | 1 |
| user | 1 | 1 |
| view | 1 | 1 |
| web | 3 | 1 |
| archived | 1 | 0 |
| connection | 1 | 0 |
| delegation | 2 | 0 |
| diff | 4 | 0 |
| import | 1 | 0 |
| main | 2 | 0 |
| plan | 1 | 0 |
| quick | 1 | 0 |
| read | 1 | 0 |
| restore | 1 | 0 |
| surf | 1 | 0 |
| surface | 2 | 0 |
| today | 1 | 0 |
| tour | 7 | 0 |
| welcome | 4 | 0 |
