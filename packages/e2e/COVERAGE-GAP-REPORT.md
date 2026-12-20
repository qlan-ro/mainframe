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
| Defined | 1723 |
| Referenced | 629 |
| Unused | 1094 |
| Dead selectors | 23 |

## Dead selectors

- `advisor-project-${…}` — referenced by: sidebar-chrome.spec.ts
- `ask-question-card` — referenced by: wait.ts
- `changes-panel` — referenced by: files-tree.spec.ts
- `chat-composer-worktree-missing` — referenced by: composer.spec.ts
- `composer-adapter-locked-codex` — referenced by: composer-providers.spec.ts
- `inspector-tab-changes` — referenced by: files-tree.spec.ts
- `inspector-tab-files` — referenced by: files-tree.spec.ts
- `message-image-thumb` — referenced by: composer.spec.ts
- `permission-card` — referenced by: wait.ts
- `plan-approval-card` — referenced by: wait.ts
- `probe-input` — referenced by: windowed-history-measurement.spec.ts
- `probe-row` — referenced by: windowed-history-measurement.spec.ts
- `session-bar-status` — referenced by: wait.ts
- `session-panel-section-toggle-context` — referenced by: session-panel.spec.ts
- `tasks-board-project-${…}` — referenced by: sidebar-chrome.spec.ts
- `tasks-surface-pick` — referenced by: sidebar-chrome.spec.ts
- `toast-action` — referenced by: testids.ts
- `toast-close` — referenced by: testids.ts
- `toast-details` — referenced by: testids.ts
- `tool-card` — referenced by: wait.ts
- `workspace-surface-close` — referenced by: workspace-surface.spec.ts
- `zone-button-tab-dropdown` — referenced by: zones.ts
- `zone-tab-dropdown-option-${…}` — referenced by: zones.ts

## Per-spec health

| Spec | Live | Dead |
|---|---|---|
| app-tauri.ts | 0 | 0 |
| automations-library.spec.ts | 28 | 0 |
| chat.spec.ts | 28 | 0 |
| composer-advanced.spec.ts | 88 | 0 |
| composer-catalog.spec.ts | 3 | 0 |
| composer-providers.spec.ts | 15 | 2 |
| composer.spec.ts | 70 | 2 |
| daemon-picker.spec.ts | 66 | 0 |
| daemon.ts | 0 | 0 |
| directory-picker.spec.ts | 53 | 0 |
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
| files-tree.spec.ts | 49 | 3 |
| find-in-path.spec.ts | 55 | 0 |
| focus-line.spec.ts | 6 | 0 |
| fork-from-message.spec.ts | 21 | 0 |
| gates.spec.ts | 119 | 0 |
| git-branch.spec.ts | 82 | 0 |
| global-setup.ts | 0 | 0 |
| headless-chat.ts | 0 | 0 |
| history-paint.ts | 6 | 0 |
| history-performance-wire.ts | 0 | 0 |
| history-performance.ts | 13 | 0 |
| layout.spec.ts | 44 | 0 |
| live-adapter.spec.ts | 1 | 0 |
| mcp-delegate.spec.ts | 24 | 0 |
| menus.ts | 0 | 0 |
| new-session-prefill.spec.ts | 15 | 0 |
| overlay-scrollbars.spec.ts | 10 | 0 |
| page-objects.ts | 20 | 0 |
| plan-clear-context.spec.ts | 7 | 0 |
| port-guard.ts | 0 | 0 |
| preview.spec.ts | 49 | 0 |
| projects.ts | 7 | 0 |
| provider-switch.spec.ts | 9 | 0 |
| raw-ws-client.ts | 0 | 0 |
| review-panel.spec.ts | 65 | 0 |
| selection-hold.spec.ts | 11 | 0 |
| session-panel-jumps.spec.ts | 10 | 0 |
| session-panel.spec.ts | 126 | 1 |
| session-tabs.spec.ts | 22 | 0 |
| sessions-draft-empty.spec.ts | 24 | 0 |
| sessions-draft-helpers.ts | 7 | 0 |
| sessions-draft-navigation.spec.ts | 23 | 0 |
| sessions-draft.spec.ts | 19 | 0 |
| sessions-filters.spec.ts | 40 | 0 |
| sessions-list.spec.ts | 26 | 0 |
| sessions-rows.spec.ts | 36 | 0 |
| sessions-tags.spec.ts | 49 | 0 |
| sessions.spec.ts | 51 | 0 |
| settings.spec.ts | 69 | 0 |
| setup.ts | 1 | 0 |
| sidebar-chrome.spec.ts | 20 | 3 |
| spotlight.spec.ts | 40 | 0 |
| stress-matrix.spec.ts | 12 | 0 |
| tasks.spec.ts | 171 | 0 |
| testids.ts | 0 | 3 |
| title-bar.spec.ts | 21 | 0 |
| tool-cards-history.spec.ts | 14 | 0 |
| tool-cards.spec.ts | 57 | 0 |
| transcript-work.spec.ts | 17 | 0 |
| transcript.spec.ts | 29 | 0 |
| transcript.ts | 0 | 0 |
| viewers.spec.ts | 55 | 0 |
| wait.ts | 3 | 0 |
| wait.ts | 0 | 7 |
| window-states.spec.ts | 36 | 0 |
| windowed-history-lifecycle.spec.ts | 26 | 0 |
| windowed-history-measurement.spec.ts | 4 | 7 |
| windowed-history-performance.spec.ts | 0 | 0 |
| windowed-history-protocol.spec.ts | 0 | 0 |
| windowed-history-virtualization.spec.ts | 23 | 0 |
| windowed-history.spec.ts | 22 | 0 |
| windowed-history.ts | 0 | 0 |
| windowed-history.ts | 0 | 0 |
| workspace-chats.spec.ts | 39 | 0 |
| workspace-surface.spec.ts | 50 | 1 |
| ws-control.ts | 0 | 0 |
| zones.ts | 0 | 2 |

## Untested surfaces, ranked

| Surface | Defined | Unused |
|---|---|---|
| chat | 256 | 143 |
| automations | 92 | 80 |
| composer | 126 | 75 |
| artifact | 68 | 68 |
| cloud | 59 | 59 |
| shared | 46 | 46 |
| bot | 45 | 45 |
| tasks | 91 | 43 |
| published | 37 | 37 |
| session | 87 | 37 |
| sessions | 107 | 34 |
| project | 42 | 33 |
| settings | 48 | 31 |
| skills | 24 | 24 |
| run | 22 | 21 |
| workspace | 46 | 18 |
| share | 17 | 17 |
| follow | 15 | 15 |
| preview | 33 | 15 |
| external | 15 | 14 |
| url | 14 | 14 |
| worker | 13 | 13 |
| shell | 16 | 12 |
| placement | 11 | 11 |
| consult | 9 | 9 |
| daemon | 26 | 9 |
| my | 9 | 9 |
| viewer | 27 | 9 |
| specialist | 8 | 8 |
| editor | 29 | 7 |
| html | 7 | 7 |
| image | 8 | 6 |
| automation | 5 | 5 |
| git | 35 | 5 |
| handoff | 5 | 5 |
| review | 26 | 5 |
| sidebar | 9 | 5 |
| toast | 5 | 5 |
| add | 4 | 4 |
| cleanup | 4 | 4 |
| error | 4 | 4 |
| mac | 4 | 4 |
| save | 4 | 4 |
| search | 12 | 4 |
| content | 3 | 3 |
| file | 15 | 3 |
| gate | 3 | 3 |
| pairing | 3 | 3 |
| remote | 3 | 3 |
| shortcuts | 3 | 3 |
| tool | 7 | 3 |
| tunnel | 3 | 3 |
| app | 2 | 2 |
| csv | 2 | 2 |
| directory | 14 | 2 |
| draft | 2 | 2 |
| history | 2 | 2 |
| idle | 2 | 2 |
| md | 2 | 2 |
| named | 5 | 2 |
| pasted | 2 | 2 |
| request | 2 | 2 |
| smart | 2 | 2 |
| task | 2 | 2 |
| title | 3 | 2 |
| usage | 2 | 2 |
| bots | 1 | 1 |
| confirm | 1 | 1 |
| dialog | 2 | 1 |
| find | 9 | 1 |
| instruction | 1 | 1 |
| knowledge | 1 | 1 |
| library | 1 | 1 |
| new | 1 | 1 |
| permission | 1 | 1 |
| personal | 1 | 1 |
| reload | 1 | 1 |
| retry | 1 | 1 |
| setup | 1 | 1 |
| step | 1 | 1 |
| thread | 3 | 1 |
| transcript | 1 | 1 |
| trigger | 1 | 1 |
| web | 3 | 1 |
| welcome | 4 | 1 |
| advisor | 2 | 0 |
| archived | 1 | 0 |
| connection | 1 | 0 |
| diff | 4 | 0 |
| follow${…} | 1 | 0 |
| import | 1 | 0 |
| main | 2 | 0 |
| markdown | 3 | 0 |
| quick | 1 | 0 |
| read | 1 | 0 |
| restore | 1 | 0 |
| show | 1 | 0 |
| side | 4 | 0 |
| surf | 1 | 0 |
| surface | 2 | 0 |
| tour | 8 | 0 |
