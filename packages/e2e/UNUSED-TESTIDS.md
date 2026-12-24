# e2e — test-ids not referenced by any test

_Generated 2026-12-14. Source: packages/ui/src data-testids (2022) minus e2e references
(666). Unused: 1356._

> "Unused" means the test-id string isn't referenced in a Playwright locator or passed as a bare
> string to a helper. Some of these elements ARE exercised via role/text locators (e.g. permission
> buttons via getByRole), so this lists selector gaps, not necessarily untested behavior. `${…}`
> marks templated id families.

## chat (153)

- `chat-agent-earlier-${…}`
- `chat-agent-earlier-steps-${…}`
- `chat-agent-history-retry-${…}`
- `chat-agent-later-${…}`
- `chat-agent-message-attribution`
- `chat-agent-message-card-${…}`
- `chat-agent-model`
- `chat-agent-progress`
- `chat-agent-steps`
- `chat-ask-answer-notes`
- `chat-ask-answer-preview`
- `chat-ask-next`
- `chat-ask-pager`
- `chat-ask-previous`
- `chat-ask-progress`
- `chat-ask-question`
- `chat-ask-status`
- `chat-background-output-${…}`
- `chat-background-output-error`
- `chat-background-output-truncated`
- `chat-bash-copy`
- `chat-bash-description`
- `chat-bash-region`
- `chat-bash-wrap`
- `chat-capture-selector`
- `chat-code-block`
- `chat-code-wrap`
- `chat-completed-${…}`
- `chat-composer-agent-outbox-cancel-${…}`
- `chat-composer-agent-outbox-chip`
- `chat-composer-edit-cancel`
- `chat-composer-edit-save`
- `chat-composer-edit-toolbar`
- `chat-composer-frame`
- `chat-composer-lexical`
- `chat-composer-toolbar`
- `chat-composer-voice`
- `chat-context-not-preserved-${…}`
- `chat-context-not-preserved-dismiss-${…}`
- `chat-coordinator-fork-cancel`
- `chat-coordinator-fork-link-${…}`
- `chat-coordinator-fork-name`
- `chat-coordinator-fork-submit`
- `chat-degraded-continue`
- `chat-degraded-error`
- `chat-edit-raw`
- `chat-edit-unavailable`
- `chat-error-block`
- `chat-file-${…}`
- `chat-file-open-${…}`
- `chat-fileref-${…}`
- `chat-fileref-open-${…}`
- `chat-fileref-reveal-${…}`
- `chat-finished-${…}`
- `chat-finished-opener`
- `chat-footnote-link`
- `chat-header`
- `chat-header-note`
- `chat-header-share-project`
- `chat-history-spinner`
- `chat-image-${…}`
- `chat-image-zoom-dialog`
- `chat-image-zoom-image`
- `chat-image-zoom-trigger`
- `chat-later-boundary`
- `chat-later-spinner`
- `chat-link-copy`
- `chat-link-tunnel-state-${…}`
- `chat-link-tunnel-stop-${…}`
- `chat-load-earlier-retry`
- `chat-load-later`
- `chat-markdown-image-skeleton`
- `chat-markdown-image-unavailable`
- `chat-markdown-table-scroll`
- `chat-marker-answer`
- `chat-message-footer`
- `chat-message-quote`
- `chat-message-read`
- `chat-message-read-stop`
- `chat-message-session-chip-${…}`
- `chat-moved-note-${…}`
- `chat-native-message-actions`
- `chat-pasted-text-preview`
- `chat-plan-revise-cancel`
- `chat-provider-keeps-transcript-${…}`
- `chat-provider-switch-logo-${…}`
- `chat-question-context`
- `chat-question-skip-one`
- `chat-question-text`
- `chat-queue-resume`
- `chat-queue-send-now`
- `chat-queued-bubble`
- `chat-queued-copy`
- `chat-queued-retry`
- `chat-read-only-note`
- `chat-read-reminder`
- `chat-reply-placeholder`
- `chat-row-open-file-${…}`
- `chat-step-text`
- `chat-task-stop-${…}`
- `chat-thought-${…}`
- `chat-thread-area`
- `chat-thread-fade-bottom`
- `chat-thread-fade-top`
- `chat-thread-load-error`
- `chat-thread-load-retry`
- `chat-thread-running`
- `chat-thread-running-elapsed`
- `chat-thread-running-tasks`
- `chat-thread-running-text`
- `chat-thread-tasks-finished`
- `chat-thread-waiting`
- `chat-tool-delegate-task-body-${…}`
- `chat-tool-delegate-task-earlier-${…}`
- `chat-tool-delegate-task-empty-${…}`
- `chat-tool-delegate-task-open-full-${…}`
- `chat-tool-delegate-task-prompt`
- `chat-tool-denied`
- `chat-tool-error`
- `chat-tool-images`
- `chat-turn-bookmark`
- `chat-turn-bookmark-menu`
- `chat-turn-status`
- `chat-user-attachment-${…}`
- `chat-user-attachments`
- `chat-user-message-send-error`
- `chat-user-message-unarchive`
- `chat-user-snippet-${…}`
- `chat-user-snippet-copy-${…}`
- `chat-user-snippet-expand-${…}`
- `chat-user-snippet-language-${…}`
- `chat-user-snippet-open-${…}`
- `chat-user-snippet-scroll-${…}`
- `chat-user-snippet-wrap-${…}`
- `chat-work-agents-${…}`
- `chat-work-header-${…}`
- `chat-workflow-agent-${…}`
- `chat-workflow-agent-note-${…}`
- `chat-workflow-agent-open-${…}`
- `chat-workflow-agent-toggle-${…}`
- `chat-workflow-launcher-${…}`
- `chat-workflow-launcher-open-${…}`
- `chat-workflow-launcher-result-${…}`
- `chat-workflow-panel-${…}`
- `chat-workflow-phase-${…}`
- `chat-workflow-phase-toggle-${…}`
- `chat-workflow-phase-unassigned`
- `chat-workflow-rail`
- `chat-workflow-stale-banner-${…}`
- `chat-workflow-status-pill`
- `chat-workflow-upnext`
- `chat-workflow-upnext-${…}`
- `chat-workflow-upnext-toggle`

## automations (85)

- `automations-blank-build`
- `automations-blank-describe`
- `automations-blank-state`
- `automations-condition-${…}`
- `automations-condition-add-${…}`
- `automations-condition-remove-${…}`
- `automations-describe`
- `automations-describe-back`
- `automations-describe-draft`
- `automations-describe-input`
- `automations-describe-open-editor`
- `automations-describe-retry`
- `automations-details-edit`
- `automations-details-not-found`
- `automations-details-overview`
- `automations-details-run`
- `automations-details-step-${…}`
- `automations-details-toggle`
- `automations-discard-confirm`
- `automations-draft-preview`
- `automations-editor`
- `automations-editor-cancel`
- `automations-editor-issue-${…}`
- `automations-editor-issues`
- `automations-editor-project`
- `automations-editor-project-${…}`
- `automations-editor-project-name`
- `automations-editor-save`
- `automations-empty`
- `automations-empty-new`
- `automations-file-item${…}`
- `automations-if-add-condition-${…}`
- `automations-if-add-otherwise-${…}`
- `automations-if-match-all`
- `automations-if-match-any`
- `automations-if-remove-otherwise-${…}`
- `automations-library`
- `automations-loop-max-${…}`
- `automations-loop-mode-${…}`
- `automations-loop-recipe-${…}`
- `automations-parallel-add-branch-${…}`
- `automations-parallel-branch-${…}`
- `automations-parallel-branch-remove-${…}`
- `automations-parallel-recipe-${…}`
- `automations-parallel-remove-confirm-${…}`
- `automations-recipe-root`
- `automations-repeat-concurrency-${…}`
- `automations-repeat-concurrency-caveat-${…}`
- `automations-repeat-concurrency-mode-${…}`
- `automations-repeat-items-${…}`
- `automations-repeat-items-picker-${…}`
- `automations-retry-attempts-${…}`
- `automations-retry-recipe-${…}`
- `automations-retry-warning-${…}`
- `automations-run-cancel`
- `automations-run-error`
- `automations-run-load`
- `automations-run-not-found`
- `automations-run-step-${…}`
- `automations-run-timeline`
- `automations-runs`
- `automations-runs-column`
- `automations-runs-empty`
- `automations-runs-overview`
- `automations-runs-row-${…}`
- `automations-section-describe`
- `automations-section-details`
- `automations-section-editor`
- `automations-sidebar`
- `automations-sidebar-empty`
- `automations-sidebar-row-project-${…}`
- `automations-sidebar-row-status`
- `automations-skill-item${…}`
- `automations-step-${…}`
- `automations-step-config-${…}`
- `automations-step-delete-${…}`
- `automations-step-grip-${…}`
- `automations-step-issues-${…}`
- `automations-step-setup-${…}`
- `automations-step-title-${…}`
- `automations-trigger-${…}`
- `automations-webhook-${…}`
- `automations-when-add`
- `automations-when-add-${…}`
- `automations-when-add-menu`

## artifact (83)

- `artifact-agent-change`
- `artifact-agent-compare`
- `artifact-agent-keep`
- `artifact-agent-undo`
- `artifact-agent-undo-both`
- `artifact-archived`
- `artifact-back`
- `artifact-bar`
- `artifact-card-open`
- `artifact-card-open-browser`
- `artifact-card-result`
- `artifact-close`
- `artifact-cloud-away`
- `artifact-copy-link`
- `artifact-draft-changes`
- `artifact-draft-result`
- `artifact-edit`
- `artifact-file`
- `artifact-file-${…}`
- `artifact-interactive`
- `artifact-latest`
- `artifact-library`
- `artifact-library-binary-edit-guard`
- `artifact-library-binary-preview`
- `artifact-library-capture-cancel`
- `artifact-library-capture-dir-${…}`
- `artifact-library-capture-entry-badge-${…}`
- `artifact-library-capture-entrypoint-${…}`
- `artifact-library-capture-error`
- `artifact-library-capture-file-${…}`
- `artifact-library-capture-files-error`
- `artifact-library-capture-remove-${…}`
- `artifact-library-capture-search`
- `artifact-library-capture-selected`
- `artifact-library-capture-submit`
- `artifact-library-capture-title`
- `artifact-library-capture-up`
- `artifact-library-capture-view`
- `artifact-library-close`
- `artifact-library-copy-source`
- `artifact-library-dirty-discard`
- `artifact-library-dirty-guard`
- `artifact-library-dirty-stay`
- `artifact-library-discard`
- `artifact-library-draft-${…}`
- `artifact-library-draft-error`
- `artifact-library-draft-retry`
- `artifact-library-editor`
- `artifact-library-empty-capture`
- `artifact-library-html-iframe`
- `artifact-library-html-preview`
- `artifact-library-image-preview`
- `artifact-library-list-empty`
- `artifact-library-list-error`
- `artifact-library-list-retry`
- `artifact-library-markdown-preview`
- `artifact-library-open-capture`
- `artifact-library-save`
- `artifact-library-save-error`
- `artifact-library-search`
- `artifact-library-stale-banner`
- `artifact-library-stale-diff`
- `artifact-library-stale-discard`
- `artifact-library-stale-reload`
- `artifact-library-stale-save-anyway`
- `artifact-library-text-preview`
- `artifact-mark-reviewed`
- `artifact-old-version`
- `artifact-permission-${…}`
- `artifact-permissions`
- `artifact-reload`
- `artifact-rename`
- `artifact-rename-folder`
- `artifact-rename-title`
- `artifact-restore`
- `artifact-review`
- `artifact-review-banner`
- `artifact-review-note`
- `artifact-review-reviewer`
- `artifact-run-retry`
- `artifact-source`
- `artifact-title`
- `artifact-view-${…}`

## composer (77)

- `composer-activity-gate-toggle`
- `composer-activity-open`
- `composer-activity-row-open`
- `composer-activity-stalled`
- `composer-activity-stop`
- `composer-activity-strip`
- `composer-activity-toggle`
- `composer-adapter-switch-blocked-${…}`
- `composer-attachment-preview`
- `composer-attachments`
- `composer-audience`
- `composer-bot-item-${…}`
- `composer-branch-manage`
- `composer-branch-menu`
- `composer-branch-more`
- `composer-branch-worktree-${…}`
- `composer-capture-tile`
- `composer-changes-popover`
- `composer-chip-${…}`
- `composer-command-item-${…}`
- `composer-context-breakdown-bar`
- `composer-context-category-${…}`
- `composer-context-compact`
- `composer-context-header`
- `composer-draft-strip`
- `composer-dropzone`
- `composer-file-reference`
- `composer-file-reference-input`
- `composer-file-reference-remove`
- `composer-folder-menu`
- `composer-folder-option-${…}`
- `composer-folder-picker`
- `composer-input-folder-option`
- `composer-input-folders`
- `composer-mention-session-${…}`
- `composer-model-add-provider`
- `composer-model-announcement`
- `composer-model-caption`
- `composer-model-current`
- `composer-model-favourite-${…}`
- `composer-model-favourites`
- `composer-model-footer`
- `composer-model-group-${…}`
- `composer-model-list`
- `composer-model-locked`
- `composer-model-none`
- `composer-model-older-header`
- `composer-model-permission-popover`
- `composer-model-permission-select`
- `composer-model-permissions`
- `composer-model-permissions-chip`
- `composer-model-picker`
- `composer-model-search`
- `composer-note-edit`
- `composer-permission-announcement`
- `composer-permission-planning-note`
- `composer-permission-popover`
- `composer-permission-section`
- `composer-permission-slider`
- `composer-provider-blocked`
- `composer-quote-text`
- `composer-reference-file`
- `composer-run-on`
- `composer-run-on-${…}`
- `composer-run-on-menu`
- `composer-segment`
- `composer-segment-input`
- `composer-temporary`
- `composer-tuning-warning`
- `composer-unsent`
- `composer-unsent-copy`
- `composer-unsent-discard`
- `composer-unsent-reason`
- `composer-unsent-restore`
- `composer-where`
- `composer-worktree-busy`
- `composer-worktree-open-folder`

## cloud (72)

- `cloud-access-ended`
- `cloud-away`
- `cloud-issues-comment-${…}`
- `cloud-issues-comment-error`
- `cloud-issues-comment-input`
- `cloud-issues-comment-submit`
- `cloud-issues-comments`
- `cloud-issues-conflict`
- `cloud-issues-conflict-overwrite`
- `cloud-issues-conflict-reload`
- `cloud-issues-create-assignee`
- `cloud-issues-create-cancel`
- `cloud-issues-create-description`
- `cloud-issues-create-dialog`
- `cloud-issues-create-error`
- `cloud-issues-create-submit`
- `cloud-issues-create-title`
- `cloud-issues-detail-dialog`
- `cloud-issues-detail-error`
- `cloud-issues-detail-loading`
- `cloud-issues-edit-assignee`
- `cloud-issues-edit-description`
- `cloud-issues-edit-error`
- `cloud-issues-edit-save`
- `cloud-issues-edit-status`
- `cloud-issues-edit-title`
- `cloud-join-open`
- `cloud-menu`
- `cloud-saved-notice`
- `cloud-saved-sign-in`
- `cloud-sign-in`
- `cloud-sign-out`
- `cloud-sign-out-everywhere`
- `cloud-sign-out-everywhere-confirm`
- `cloud-sign-out-everywhere-dialog`
- `cloud-team-action-cancel`
- `cloud-team-action-confirm`
- `cloud-team-action-dialog`
- `cloud-team-action-error`
- `cloud-team-delete-project`
- `cloud-team-delete-row`
- `cloud-team-invite-cancel`
- `cloud-team-invite-copy`
- `cloud-team-invite-create`
- `cloud-team-invite-dialog`
- `cloud-team-invite-done`
- `cloud-team-invite-error`
- `cloud-team-invite-link`
- `cloud-team-invite-open`
- `cloud-team-join-cancel`
- `cloud-team-join-decline`
- `cloud-team-join-dialog`
- `cloud-team-join-error`
- `cloud-team-join-link`
- `cloud-team-join-submit`
- `cloud-team-leave`
- `cloud-team-leave-row`
- `cloud-team-load-error`
- `cloud-team-loading`
- `cloud-team-manage-${…}`
- `cloud-team-member-${…}`
- `cloud-team-pending-${…}`
- `cloud-team-preview-local`
- `cloud-team-preview-shared`
- `cloud-team-private-notes`
- `cloud-team-remove-${…}`
- `cloud-team-retry`
- `cloud-team-settings`
- `cloud-team-setup`
- `cloud-team-share-instructions`
- `cloud-team-transfer-${…}`
- `cloud-team-withdraw-${…}`

## project (61)

- `project-avatar`
- `project-bots-add`
- `project-bots-empty`
- `project-bots-home-${…}`
- `project-consult`
- `project-folders`
- `project-folders-retry`
- `project-hide-${…}`
- `project-instructions`
- `project-instructions-budget`
- `project-instructions-cancel`
- `project-instructions-followed`
- `project-instructions-input`
- `project-instructions-keep`
- `project-instructions-own`
- `project-instructions-retry`
- `project-instructions-share-own`
- `project-instructions-text`
- `project-instructions-use-latest`
- `project-instructions-waiting`
- `project-join-link`
- `project-knowledge`
- `project-knowledge-add`
- `project-knowledge-confirm`
- `project-knowledge-input`
- `project-knowledge-own`
- `project-knowledge-remove-${…}`
- `project-library`
- `project-memory-edit`
- `project-memory-off`
- `project-menu-${…}`
- `project-pin-${…}`
- `project-remote-bot-${…}`
- `project-session-${…}`
- `project-settings-retry`
- `project-shared-bot-voice`
- `project-sign-in`
- `project-status-${…}`
- `project-task-${…}`
- `project-task-new`
- `project-task-retry`
- `project-voice`
- `project-workers-access`
- `project-workers-access-${…}`
- `project-workers-add`
- `project-workers-cancel`
- `project-workers-check-${…}`
- `project-workers-confirm`
- `project-workers-confirmation`
- `project-workers-empty`
- `project-workers-grant-${…}`
- `project-workers-member-${…}`
- `project-workers-menu-${…}`
- `project-workers-refresh`
- `project-workers-retire-${…}`
- `project-workers-row-${…}`
- `project-workers-section`
- `project-workers-update-${…}`
- `project-workers-update-cancel`
- `project-workers-update-confirm`
- `project-workers-update-dialog`

## shared (55)

- `shared-bot-ask`
- `shared-bot-audience`
- `shared-bot-edit-${…}`
- `shared-bot-edit-cancel`
- `shared-bot-edit-conflict`
- `shared-bot-edit-instructions`
- `shared-bot-edit-keep`
- `shared-bot-edit-model`
- `shared-bot-edit-model-${…}`
- `shared-bot-edit-model-default`
- `shared-bot-edit-name`
- `shared-bot-edit-new-readers`
- `shared-bot-edit-retry`
- `shared-bot-edit-save`
- `shared-bot-edit-use-latest`
- `shared-bot-input`
- `shared-bot-loading`
- `shared-bot-lost`
- `shared-bot-offline`
- `shared-bot-open-${…}`
- `shared-bot-readonly`
- `shared-bot-remove`
- `shared-bot-request-failed`
- `shared-bot-request-loading`
- `shared-bot-request-retry`
- `shared-bot-send`
- `shared-bot-send-error`
- `shared-bot-settings-${…}`
- `shared-bot-settings-close`
- `shared-bot-settings-open-${…}`
- `shared-bot-stop`
- `shared-bot-stopped`
- `shared-bot-view`
- `shared-bot-voice`
- `shared-bot-waiting`
- `shared-bot-waits-${…}`
- `shared-bots-waiting`
- `shared-home-${…}`
- `shared-project-${…}`
- `shared-projects`
- `shared-projects-retry`
- `shared-row-${…}`
- `shared-session`
- `shared-session-${…}`
- `shared-session-check-device`
- `shared-session-fork`
- `shared-session-fork-error`
- `shared-session-forked`
- `shared-session-live`
- `shared-session-open-fork`
- `shared-session-row-${…}`
- `shared-sessions`
- `shared-sessions-retry`
- `shared-tool-${…}`
- `shared-transcript`

## tasks (54)

- `tasks-board-loading`
- `tasks-board-retry`
- `tasks-delete-confirm`
- `tasks-edit-body`
- `tasks-edit-project`
- `tasks-empty-clear`
- `tasks-empty-new`
- `tasks-github-banner`
- `tasks-github-banner-dismiss`
- `tasks-github-banner-report`
- `tasks-github-credential`
- `tasks-github-credential-connected`
- `tasks-github-credential-replace`
- `tasks-github-import-all`
- `tasks-github-import-cancel`
- `tasks-github-import-confirm`
- `tasks-github-import-dialog`
- `tasks-github-import-error`
- `tasks-github-import-issue-${…}`
- `tasks-github-import-update-token`
- `tasks-github-link-cancel`
- `tasks-github-link-confirm`
- `tasks-github-link-dialog`
- `tasks-github-link-missing`
- `tasks-github-menu-import`
- `tasks-github-menu-report`
- `tasks-github-menu-sync`
- `tasks-github-menu-token`
- `tasks-github-menu-unlink`
- `tasks-github-pill`
- `tasks-github-publish-cancel`
- `tasks-github-publish-confirm`
- `tasks-github-publish-dialog`
- `tasks-github-publish-labels`
- `tasks-github-remote-${…}`
- `tasks-github-remotes-retry`
- `tasks-github-report-copy-${…}`
- `tasks-github-report-dialog`
- `tasks-github-report-row-${…}`
- `tasks-github-token`
- `tasks-github-token-dialog`
- `tasks-github-unlink-dialog`
- `tasks-label-ask`
- `tasks-label-create`
- `tasks-label-opt-${…}`
- `tasks-quick-project`
- `tasks-shared-${…}`
- `tasks-sidebar-edit-${…}`
- `tasks-sidebar-empty`
- `tasks-sidebar-loading`
- `tasks-sidebar-no-match`
- `tasks-sidebar-retry`
- `tasks-sidebar-row-project-${…}`
- `tasks-sidebar-start-${…}`

## bot (51)

- `bot-about-${…}`
- `bot-audience`
- `bot-audience-open-workers`
- `bot-cancel`
- `bot-chat-empty`
- `bot-edit-${…}`
- `bot-edit-cancel`
- `bot-edit-instructions`
- `bot-edit-memory`
- `bot-edit-name`
- `bot-edit-open-${…}`
- `bot-edit-provider`
- `bot-edit-reload`
- `bot-edit-save`
- `bot-edit-worker`
- `bot-exchange-${…}`
- `bot-mention-note`
- `bot-menu-${…}`
- `bot-provider`
- `bot-provider-${…}`
- `bot-remove`
- `bot-remove-${…}`
- `bot-row-${…}`
- `bot-scope`
- `bot-share-${…}`
- `bot-skill-${…}`
- `bot-skill-remove-${…}`
- `bot-skills`
- `bot-skills-add`
- `bot-skills-option-${…}`
- `bot-skills-retry`
- `bot-template-copy-${…}`
- `bot-template-menu-${…}`
- `bot-template-no-bots`
- `bot-template-publish-cancel`
- `bot-template-publish-confirm`
- `bot-template-publish-dialog`
- `bot-template-publish-error`
- `bot-template-replace-${…}`
- `bot-template-review-excluded`
- `bot-template-review-shared`
- `bot-template-row-${…}`
- `bot-template-source-bot`
- `bot-template-source-bot-${…}`
- `bot-template-target`
- `bot-template-target-${…}`
- `bot-template-target-new`
- `bot-templates-error`
- `bot-templates-retry`
- `bot-worker`
- `bot-workspace`

## worker (42)

- `worker-library-discard`
- `worker-library-kept`
- `worker-library-retry`
- `worker-library-unavailable`
- `worker-pair-again-dialog`
- `worker-pair-again-submit`
- `worker-providers-${…}`
- `worker-providers-dialog`
- `worker-providers-done`
- `worker-providers-refresh`
- `worker-providers-sign-in`
- `worker-providers-sign-in-cancel`
- `worker-providers-sign-in-check`
- `worker-session-ctx-archive`
- `worker-session-ctx-copy-id`
- `worker-session-ctx-pin`
- `worker-session-ctx-rename`
- `worker-session-ctx-tags`
- `worker-setup-back`
- `worker-setup-by-url`
- `worker-setup-dialog`
- `worker-setup-discard-${…}`
- `worker-setup-done`
- `worker-setup-edit`
- `worker-setup-later`
- `worker-setup-menu-${…}`
- `worker-setup-next`
- `worker-setup-personal`
- `worker-setup-prepare-help`
- `worker-setup-project`
- `worker-setup-project-${…}`
- `worker-setup-provider-${…}`
- `worker-setup-remove-${…}`
- `worker-setup-resume-${…}`
- `worker-setup-retry`
- `worker-setup-signed-in`
- `worker-setup-step-${…}`
- `worker-setup-try`
- `worker-setup-unfinished-${…}`
- `worker-setup-via-prepared`
- `worker-setup-via-ssh`
- `worker-setup-without`

## voice (39)

- `voice-audience`
- `voice-bar`
- `voice-bar-end`
- `voice-bar-mute`
- `voice-bar-open`
- `voice-caption`
- `voice-default`
- `voice-detail`
- `voice-discard`
- `voice-end`
- `voice-fix-${…}`
- `voice-interrupt`
- `voice-key-close`
- `voice-key-dialog`
- `voice-key-enter`
- `voice-key-get`
- `voice-key-remove-dialog`
- `voice-key-show-window`
- `voice-key-step`
- `voice-keys`
- `voice-mode-exact`
- `voice-mode-live`
- `voice-mute`
- `voice-panel`
- `voice-reading-rate`
- `voice-reading-rate-${…}`
- `voice-reading-sample`
- `voice-reading-voice`
- `voice-reading-voice-${…}`
- `voice-retry`
- `voice-send-again`
- `voice-setup`
- `voice-setup-cancel`
- `voice-setup-consent`
- `voice-setup-start`
- `voice-state`
- `voice-talk`
- `voice-unconfirmed`
- `voice-usage`

## settings (32)

- `settings-about-homedir`
- `settings-chat-chip-composer`
- `settings-chat-history-turns`
- `settings-chat-show-mentioned-files`
- `settings-chat-show-running-steps`
- `settings-config-conflicts-warning`
- `settings-default-provider-option-${…}`
- `settings-default-provider-option-auto`
- `settings-default-provider-select`
- `settings-keybinding-conflict-${…}`
- `settings-keybinding-record-${…}`
- `settings-keybinding-reset-${…}`
- `settings-keybinding-row-${…}`
- `settings-keybinding-steal-${…}`
- `settings-keybindings-group-${…}`
- `settings-keybindings-reset-all`
- `settings-load-retry`
- `settings-notify-attention-request-toggle`
- `settings-notify-delegated-chat-results-toggle`
- `settings-notify-plugin-toggle`
- `settings-notify-worktree-offers-toggle`
- `settings-pane-about`
- `settings-pane-chat`
- `settings-pane-credentials`
- `settings-pane-external-clients`
- `settings-pane-keybindings`
- `settings-pane-notifications`
- `settings-pane-providers`
- `settings-pane-remote-access`
- `settings-pane-voice`
- `settings-remote-access-port-tunnels-section`
- `settings-request-toast-${…}`

## session (31)

- `session-action-share`
- `session-handed-off-note`
- `session-moved-note`
- `session-moved-open`
- `session-panel-activity-jump-${…}`
- `session-panel-activity-loading`
- `session-panel-activity-retry`
- `session-panel-activity-stop-${…}`
- `session-panel-attachments-more`
- `session-panel-bookmark-jump`
- `session-panel-bookmark-remove`
- `session-panel-bookmarks`
- `session-panel-context-file-${…}`
- `session-panel-launch-empty`
- `session-panel-launch-loading`
- `session-panel-launch-retry`
- `session-panel-launch-spinner-${…}`
- `session-panel-mentions-all`
- `session-panel-none`
- `session-panel-output-running`
- `session-panel-section-prs`
- `session-panel-sections`
- `session-panel-skills-loading`
- `session-panel-skills-retry`
- `session-panel-summary-pr-${…}`
- `session-panel-tasks-attachments`
- `session-panel-tasks-attachments-clear`
- `session-panel-tasks-error`
- `session-panel-tasks-loading`
- `session-panel-tasks-retry`
- `session-panel-workflow-phaseless`

## credentials (30)

- `credentials-accept-plaintext`
- `credentials-access`
- `credentials-add`
- `credentials-cannot-approve`
- `credentials-check-again`
- `credentials-decline-${…}`
- `credentials-empty`
- `credentials-failed`
- `credentials-form`
- `credentials-form-cancel`
- `credentials-form-submit`
- `credentials-grants`
- `credentials-hosts`
- `credentials-locked`
- `credentials-locked-retry`
- `credentials-name`
- `credentials-no-keychain`
- `credentials-no-keychain-retry`
- `credentials-offer-plaintext`
- `credentials-other-key`
- `credentials-other-key-warning`
- `credentials-plaintext`
- `credentials-project-worker`
- `credentials-remove`
- `credentials-request-${…}`
- `credentials-retry`
- `credentials-review-${…}`
- `credentials-row-${…}`
- `credentials-signer-retry`
- `credentials-stop-plaintext`

## run (29)

- `run-console-clear`
- `run-console-drawer`
- `run-console-drawer-toggle`
- `run-console-log-area`
- `run-console-log-lines`
- `run-console-resize`
- `run-on-accept-checkout`
- `run-on-add-folder`
- `run-on-back`
- `run-on-clone`
- `run-on-clone-cancel`
- `run-on-clone-folder`
- `run-on-clone-form`
- `run-on-clone-start`
- `run-on-clone-url`
- `run-on-confirm`
- `run-on-differences`
- `run-on-input-${…}`
- `run-on-inputs`
- `run-on-location`
- `run-on-no-back`
- `run-on-origin-revision`
- `run-on-own-copy`
- `run-on-panel`
- `run-on-project-${…}`
- `run-on-revision-status`
- `run-on-revisions`
- `run-on-worker-revision`
- `run-terminal-${…}`

## sessions (26)

- `sessions-archive-cancel`
- `sessions-ctx-fork`
- `sessions-ctx-side-chat`
- `sessions-draft-row-title`
- `sessions-firstrun-join`
- `sessions-firstrun-no-project`
- `sessions-import-back`
- `sessions-meta-card-delegated-by`
- `sessions-meta-card-fork-count`
- `sessions-meta-card-forked-from`
- `sessions-meta-card-label-${…}`
- `sessions-meta-card-no-project`
- `sessions-meta-card-provider`
- `sessions-meta-card-started-by`
- `sessions-meta-card-temporary`
- `sessions-meta-card-title`
- `sessions-row-fork-nest-2`
- `sessions-row-hint`
- `sessions-row-holder`
- `sessions-row-moved`
- `sessions-row-provider-logo`
- `sessions-tag-popover-error`
- `sessions-welcome-recent-retry`
- `sessions-welcome-tasks`
- `sessions-welcome-tasks-retry`
- `sessions-welcome-tile`

## skills (24)

- `skills-browse-catalog-empty`
- `skills-browse-catalog-unavailable`
- `skills-browse-loading`
- `skills-browse-manifest-error`
- `skills-browse-no-results`
- `skills-browse-search`
- `skills-browse-search-error`
- `skills-browse-skeleton`
- `skills-row-${…}`
- `skills-row-action-${…}`
- `skills-row-scope-${…}`
- `skills-section-adapter-note`
- `skills-section-cli-unavailable`
- `skills-section-failure-tail`
- `skills-section-failure-tail-toggle`
- `skills-section-install`
- `skills-section-install-scope`
- `skills-section-install-scope-${…}`
- `skills-section-skill-name-input`
- `skills-section-skill-option-${…}`
- `skills-section-skill-picker-empty`
- `skills-section-skill-picker-spinner`
- `skills-section-source`
- `skills-section-source-error`

## workspace (23)

- `workspace-agent-export`
- `workspace-agent-history-${…}`
- `workspace-agent-report-${…}`
- `workspace-agent-retry-${…}`
- `workspace-agent-run-retry-${…}`
- `workspace-agent-steps-omitted-${…}`
- `workspace-agent-stop-${…}`
- `workspace-chat-export`
- `workspace-chat-retry-${…}`
- `workspace-chat-unlisted-${…}`
- `workspace-pane-close-${…}`
- `workspace-pane-open-url-${…}`
- `workspace-pane-set-up-launch-${…}`
- `workspace-picker-launch-retry`
- `workspace-picker-launch-stop-${…}`
- `workspace-picker-recent-${…}`
- `workspace-picker-set-up-launch`
- `workspace-tab-state-${…}`
- `workspace-tab-stop-${…}`
- `workspace-tab-title-${…}`
- `workspace-tab-unsaved-${…}`
- `workspace-url-entry`
- `workspace-url-entry-input`

## published (22)

- `published-${…}`
- `published-add-comment`
- `published-cancel`
- `published-comment`
- `published-compare-file`
- `published-compare-version`
- `published-destination`
- `published-earlier-comments-${…}`
- `published-file`
- `published-folder`
- `published-folder-name`
- `published-inbox-${…}`
- `published-inspect-bundle`
- `published-issue`
- `published-item-${…}`
- `published-link-issue`
- `published-new-folder`
- `published-note`
- `published-restore-${…}`
- `published-retry`
- `published-submit`
- `published-version-${…}`

## approval (21)

- `approval-approve`
- `approval-before`
- `approval-chat`
- `approval-close`
- `approval-decline`
- `approval-duration`
- `approval-ended`
- `approval-grantee`
- `approval-ids`
- `approval-new-key`
- `approval-problem`
- `approval-request`
- `approval-rules`
- `approval-storage`
- `approval-title`
- `approval-value`
- `approval-warning-delegated`
- `approval-warning-held`
- `approval-warning-key`
- `approval-warning-plaintext`
- `approval-worker`

## hand (17)

- `hand-off-check-again`
- `hand-off-check-close`
- `hand-off-check-dialog`
- `hand-off-close`
- `hand-off-done`
- `hand-off-folder`
- `hand-off-next-step`
- `hand-off-person-note`
- `hand-off-project-clone`
- `hand-off-provider-${…}`
- `hand-off-reconnect`
- `hand-off-retry`
- `hand-off-to-${…}`
- `hand-off-unknown-target`
- `hand-off-unseen`
- `hand-off-unsent`
- `hand-off-withdraws`

## preview (15)

- `preview-annotation-backdrop`
- `preview-annotation-cancel`
- `preview-annotation-input-${…}`
- `preview-annotation-item-${…}`
- `preview-annotation-list`
- `preview-annotation-popover`
- `preview-annotation-submit`
- `preview-body-tunnel-failed`
- `preview-device-toggle`
- `preview-instance-${…}`
- `preview-toolbar-capture`
- `preview-toolbar-region`
- `preview-tunnel-pending`
- `preview-url-back`
- `preview-url-forward`

## external (14)

- `external-clients-access`
- `external-clients-add`
- `external-clients-answer-prompts`
- `external-clients-confirm-${…}`
- `external-clients-done`
- `external-clients-form`
- `external-clients-key`
- `external-clients-mode`
- `external-clients-name`
- `external-clients-project-${…}`
- `external-clients-revoke-${…}`
- `external-clients-row-${…}`
- `external-session-branch`
- `external-session-worktree`

## share (14)

- `share-access`
- `share-audience`
- `share-cancel`
- `share-dialog`
- `share-error`
- `share-load-error`
- `share-load-retry`
- `share-loading`
- `share-member-${…}`
- `share-member-list`
- `share-no-members`
- `share-stop`
- `share-submit`
- `share-title-note`

## url (14)

- `url-tab-annotation-backdrop`
- `url-tab-body-blank`
- `url-tab-body-failed`
- `url-tab-body-invalid`
- `url-tab-body-loaded`
- `url-tab-body-pending`
- `url-tab-body-rejected`
- `url-tab-body-stopped`
- `url-tab-dns-notice`
- `url-tab-dns-retry`
- `url-tab-inspect-active-indicator`
- `url-tab-instance-${…}`
- `url-tab-retry`
- `url-tab-toolbar`

## take (12)

- `take-over-${…}`
- `take-over-accept`
- `take-over-cancel`
- `take-over-check-device`
- `take-over-close`
- `take-over-decline`
- `take-over-dialog`
- `take-over-finish`
- `take-over-later`
- `take-over-review`
- `take-over-worker`
- `take-over-worker-${…}`

## placement (11)

- `placement-assistant-worker`
- `placement-coordinator`
- `placement-coordinator-row`
- `placement-default-worker`
- `placement-mac-link`
- `placement-mac-link-choose`
- `placement-project-${…}`
- `placement-project-cancel`
- `placement-project-confirm`
- `placement-project-dialog`
- `placement-project-otherwise`

## review (11)

- `review-commit-error`
- `review-file-status-${…}`
- `review-file-toolbar-stat`
- `review-load-error`
- `review-load-retry`
- `review-note-${…}`
- `review-note-edit-${…}`
- `review-note-remove-${…}`
- `review-notes-apart`
- `review-notes-hint`
- `review-session-diff-fallback`

## editor (10)

- `editor-comment-widget-notice`
- `editor-comment-widget-remove`
- `editor-comment-widget-send`
- `editor-context-menu`
- `editor-references-panel`
- `editor-references-panel-close`
- `editor-references-row-${…}`
- `editor-tab`
- `editor-tab-deleted-on-disk`
- `editor-tab-readonly`

## title (10)

- `title-bar-actions`
- `title-bar-appearance`
- `title-bar-more-advisor`
- `title-bar-update`
- `title-bar-update-app`
- `title-bar-update-cli-${…}`
- `title-bar-update-dot`
- `title-bar-update-menu`
- `title-bar-update-settings`
- `title-bar-workspace`

## consult (9)

- `consult-build-revision`
- `consult-draft`
- `consult-draft-${…}`
- `consult-draft-remove`
- `consult-history`
- `consult-history-${…}`
- `consult-reload`
- `consult-return`
- `consult-stop-${…}`

## coordinator (9)

- `coordinator-elsewhere`
- `coordinator-elsewhere-open`
- `coordinator-name`
- `coordinator-provider`
- `coordinator-provider-${…}`
- `coordinator-replace`
- `coordinator-replace-cancel`
- `coordinator-replace-confirm`
- `coordinator-replace-open`

## viewer (9)

- `viewer-csv-preview-toggle`
- `viewer-csv-source`
- `viewer-csv-source-toggle`
- `viewer-shell-reveal-finder`
- `viewer-unsupported`
- `viewer-unsupported-card`
- `viewer-unsupported-icon-chip`
- `viewer-unsupported-open`
- `viewer-unsupported-reveal`

## device (7)

- `device-check-${…}`
- `device-code`
- `device-trust-cancel`
- `device-trust-confirm`
- `device-trust-dialog`
- `device-trust-error`
- `device-waiting-${…}`

## html (7)

- `html-location`
- `html-open-in-browser`
- `html-open-source`
- `html-preview-${…}`
- `html-preview-frame`
- `html-preview-result`
- `html-reload`

## search (7)

- `search-card-plain-body`
- `search-palette-bot-row-${…}`
- `search-palette-failed`
- `search-palette-footer`
- `search-palette-loading`
- `search-palette-project-row-${…}`
- `search-palette-symbol-row-${…}`

## handoff (6)

- `handoff-${…}`
- `handoff-approve-${…}`
- `handoff-decline-${…}`
- `handoff-declined`
- `handoff-offline`
- `handoff-reload`

## image (6)

- `image-context-menu`
- `image-copy`
- `image-lightbox-counter`
- `image-lightbox-current`
- `image-lightbox-next`
- `image-lightbox-prev`

## offer (6)

- `offer-banner`
- `offer-check`
- `offer-dismiss`
- `offer-hand-off-again`
- `offer-take-back`
- `offer-try-again`

## remote (6)

- `remote-access-device-remove-${…}`
- `remote-access-device-remove-confirm`
- `remote-access-devices-retry`
- `remote-access-port-tunnel-stop-${…}`
- `remote-access-tunnel-retry`
- `remote-consult-reload`

## automation (5)

- `automation-recommender-copy-${…}`
- `automation-recommender-evidence-toggle`
- `automation-recommender-loading`
- `automation-recommender-retry`
- `automation-recommender-tab-${…}`

## daemon (5)

- `daemon-add-error`
- `daemon-add-insecure`
- `daemon-add-storage-error`
- `daemon-dialog-cancel`
- `daemon-pair-insecure`

## git (5)

- `git-branch-group-${…}`
- `git-new-branch-cancel`
- `git-new-branch-start-option-${…}`
- `git-rename-cancel`
- `git-submenu-rebase`

## my (5)

- `my-instructions-edit`
- `my-work-assignment-${…}`
- `my-work-memory`
- `my-work-retry`
- `my-work-today-${…}`

## toast (5)

- `toast-description`
- `toast-details-body`
- `toast-details-close`
- `toast-details-copy`
- `toast-details-dialog`

## cleanup (4)

- `cleanup-confirm`
- `cleanup-days`
- `cleanup-preview`
- `cleanup-scope`

## error (4)

- `error-state-copy`
- `error-state-reload`
- `error-state-retry`
- `error-state-root`

## mac (4)

- `mac-build-cancel`
- `mac-build-review`
- `mac-build-use`
- `mac-build-waiting`

## move (4)

- `move-request-${…}`
- `move-request-hand-off`
- `move-request-not-now`
- `move-request-result`

## sidebar (4)

- `sidebar-account-initial`
- `sidebar-footer`
- `sidebar-usage-details`
- `sidebar-usage-refresh`

## tool (4)

- `tool-card-path-open`
- `tool-request`
- `tool-result-expand-full`
- `tool-result-image-${…}`

## content (3)

- `content-card`
- `content-card-boot-cover`
- `content-card-boot-spinner`

## draft (3)

- `draft-publish`
- `draft-reader`
- `draft-reader-still`

## file (3)

- `file-picker-loading`
- `file-tree-collapse-all`
- `file-tree-keep-open-${…}`

## gate (3)

- `gate-head-eyebrow`
- `gate-head-tile`
- `gate-head-title`

## instruction (3)

- `instruction-changes`
- `instruction-dismiss`
- `instruction-notice`

## named (3)

- `named-tunnel-clear-config`
- `named-tunnel-clear-confirm`
- `named-tunnel-toggle`

## overview (3)

- `overview-artifact-${…}`
- `overview-artifacts`
- `overview-artifacts-retry`

## setup (3)

- `setup-advisor-project`
- `setup-advisor-project-${…}`
- `setup-advisor-sidebar-section-${…}`

## shortcuts (3)

- `shortcuts-cheat-sheet`
- `shortcuts-cheat-sheet-group-${…}`
- `shortcuts-cheat-sheet-row-${…}`

## trusted (3)

- `trusted-device-remove`
- `trusted-devices-failed`
- `trusted-devices-retry`

## tunnel (3)

- `tunnel-recheck-verify`
- `tunnel-url-copy-ready`
- `tunnel-url-copy-unreachable`

## app (2)

- `app-shell-root`
- `app-waiting-daemon`

## credential (2)

- `credential-toast-later`
- `credential-toast-review`

## csv (2)

- `csv-note-add-${…}`
- `csv-note-marker-${…}`

## directory (2)

- `directory-picker-load-error-${…}`
- `directory-picker-node-loading-${…}`

## find (2)

- `find-in-path-error`
- `find-in-path-loading`

## home (2)

- `home-overview`
- `home-sign-in`

## idle (2)

- `idle-compaction-${…}`
- `idle-compaction-enabled`

## md (2)

- `md-note-add-${…}`
- `md-note-marker-${…}`

## news (2)

- `news`
- `news-${…}`

## page (2)

- `page-tab-chat`
- `page-tab-other`

## pairing (2)

- `pairing-code-copy`
- `pairing-regenerate-code`

## pasted (2)

- `pasted-text-insert`
- `pasted-text-preview`

## reading (2)

- `reading-bar`
- `reading-stop`

## request (2)

- `request-toast-${…}`
- `request-toast-session-group`

## save (2)

- `save-instructions`
- `save-team-instructions`

## smart (2)

- `smart-action-instruction-append`
- `smart-action-instruction-new-session`

## task (2)

- `task-result-dismiss`
- `task-result-retry`

## usage (2)

- `usage-logo-${…}`
- `usage-provider-${…}`

## advisor (1)

- `advisor-surface-pick`

## assigned (1)

- `assigned`

## away (1)

- `away-session`

## bots (1)

- `bots-retry-${…}`

## column (1)

- `column-guest`

## confirm (1)

- `confirm-dialog`

## dialog (1)

- `dialog-resize-grabber-${…}`

## discard (1)

- `discard-confirm`

## embed (1)

- `embed-file`

## hide (1)

- `hide-sidebar-button`

## knowledge (1)

- `knowledge-audience`

## linked (1)

- `linked-chat-${…}`

## markdown (1)

- `markdown-preview-link`

## needs (1)

- `needs-you-${…}`

## new (1)

- `new-session-initialization-retry`

## permission (1)

- `permission-mode-mismatch`

## plaintext (1)

- `plaintext-consent`

## retry (1)

- `retry-cloud-sync`

## saved (1)

- `saved-draft-${…}`

## show (1)

- `show-instructions`

## side (1)

- `side-chat-empty`

## step (1)

- `step-slider-thumb`

## thread (1)

- `thread-find-limit`

## transcript (1)

- `transcript-width-handle-${…}`

## trigger (1)

- `trigger-field-popover`

## user (1)

- `user-question`

## view (1)

- `view-header`

## web (1)

- `web-search-sources`
