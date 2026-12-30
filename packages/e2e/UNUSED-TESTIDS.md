# e2e — test-ids not referenced by any test

_Generated 2026-12-14. Source: packages/ui/src data-testids (2397) minus e2e references
(612). Unused: 1785._

> "Unused" means the test-id string isn't referenced in a Playwright locator or passed as a bare
> string to a helper. Some of these elements ARE exercised via role/text locators (e.g. permission
> buttons via getByRole), so this lists selector gaps, not necessarily untested behavior. `${…}`
> marks templated id families.

## chat (217)

- `chat-agent-batch-`
- `chat-agent-earlier-${…}`
- `chat-agent-earlier-steps-${…}`
- `chat-agent-history-retry-${…}`
- `chat-agent-later-${…}`
- `chat-agent-message-attribution`
- `chat-agent-message-card-${…}`
- `chat-agent-model`
- `chat-agent-preview`
- `chat-agent-progress`
- `chat-agent-request-`
- `chat-agent-steps`
- `chat-ask-answer-notes`
- `chat-ask-answer-preview`
- `chat-ask-next`
- `chat-ask-pager`
- `chat-ask-previous`
- `chat-ask-progress`
- `chat-ask-question`
- `chat-ask-status`
- `chat-attachment-download`
- `chat-attachment-retry`
- `chat-background-output-${…}`
- `chat-background-output-error`
- `chat-background-output-retry`
- `chat-background-output-truncated`
- `chat-bash-copy`
- `chat-bash-description`
- `chat-bash-region`
- `chat-bash-wrap`
- `chat-capture-selector`
- `chat-code-block`
- `chat-code-terminal`
- `chat-code-wrap`
- `chat-completed-${…}`
- `chat-composer-agent-outbox-cancel-${…}`
- `chat-composer-agent-outbox-chip`
- `chat-composer-focus-key`
- `chat-composer-frame`
- `chat-composer-lexical`
- `chat-composer-live`
- `chat-composer-toolbar`
- `chat-composer-voice`
- `chat-context-not-preserved-${…}`
- `chat-context-not-preserved-dismiss-${…}`
- `chat-continued`
- `chat-coordinator-fork-cancel`
- `chat-coordinator-fork-link-${…}`
- `chat-coordinator-fork-name`
- `chat-coordinator-fork-submit`
- `chat-decided`
- `chat-decided-cancel`
- `chat-decided-change`
- `chat-decided-option-${…}`
- `chat-decided-other`
- `chat-decided-row`
- `chat-decided-send`
- `chat-degraded-continue`
- `chat-degraded-error`
- `chat-degraded-keep-longer`
- `chat-diff-comment-badge`
- `chat-dropped-${…}`
- `chat-dropped-copy-`
- `chat-edit-raw`
- `chat-edit-unavailable`
- `chat-env-key`
- `chat-error-block`
- `chat-file-${…}`
- `chat-file-open-${…}`
- `chat-fileref-${…}`
- `chat-fileref-open-${…}`
- `chat-fileref-reveal-${…}`
- `chat-find-result-`
- `chat-finished-${…}`
- `chat-finished-opener`
- `chat-footnote-link`
- `chat-gate-fold`
- `chat-gate-key`
- `chat-gate-unfold`
- `chat-header-note`
- `chat-header-share-project`
- `chat-history-details`
- `chat-history-spinner`
- `chat-image-${…}`
- `chat-image-zoom-dialog`
- `chat-image-zoom-image`
- `chat-image-zoom-trigger`
- `chat-key-replaced`
- `chat-later-boundary`
- `chat-later-spinner`
- `chat-link-copy`
- `chat-link-tunnel-state-${…}`
- `chat-link-tunnel-stop-${…}`
- `chat-load-earlier-retry`
- `chat-load-later`
- `chat-markdown-image-failed`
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
- `chat-notice`
- `chat-open-attachment-${…}`
- `chat-output-location`
- `chat-pasted-text-preview`
- `chat-permission-diff`
- `chat-permission-edits`
- `chat-permission-folder`
- `chat-permission-note`
- `chat-permission-stats`
- `chat-plan-revise-cancel`
- `chat-prompt-sender-${…}`
- `chat-provider-keeps-transcript-${…}`
- `chat-provider-switch-logo-${…}`
- `chat-question-clock`
- `chat-question-context`
- `chat-question-skip-one`
- `chat-question-text`
- `chat-question-wait`
- `chat-queue-resume`
- `chat-queue-send-now`
- `chat-queued-bubble`
- `chat-queued-retry`
- `chat-queued-send-now`
- `chat-quote-in-main`
- `chat-quote-list-item`
- `chat-read-only-note`
- `chat-read-reminder`
- `chat-recover-`
- `chat-reply-placeholder`
- `chat-request-line`
- `chat-request-line-answer`
- `chat-request-line-clock`
- `chat-row-open-file-${…}`
- `chat-segment-retry`
- `chat-selection-side-chat`
- `chat-selection-task`
- `chat-sent-quote`
- `chat-session-place-link`
- `chat-step-text`
- `chat-task-stop-${…}`
- `chat-terminal-divider`
- `chat-thought-${…}`
- `chat-thread-area`
- `chat-thread-fade-bottom`
- `chat-thread-fade-top`
- `chat-thread-load-error`
- `chat-thread-load-retry`
- `chat-thread-loading-retry`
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
- `chat-tool-delegate-task-retry-${…}`
- `chat-tool-denied`
- `chat-tool-error`
- `chat-tool-images`
- `chat-turn-bookmark`
- `chat-turn-bookmark-menu`
- `chat-turn-status`
- `chat-unknown-command`
- `chat-user-attachment-${…}`
- `chat-user-attachments`
- `chat-user-message-remove`
- `chat-user-message-retry`
- `chat-user-message-send-error`
- `chat-user-message-send-failed`
- `chat-user-message-take-back`
- `chat-user-message-unarchive`
- `chat-user-message-unread`
- `chat-user-message-uploading`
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
- `chat-worktree-failure`
- `chat-worktree-setup`
- `chat-worktree-setup-failed`
- `chat-worktree-setup-output`
- `chat-worktree-setup-retry`
- `chat-worktree-setup-start-anyway`
- `chat-worktree-setup-start-now`

## composer (128)

- `composer-activity-gate-toggle`
- `composer-activity-open`
- `composer-activity-row-open`
- `composer-activity-stalled`
- `composer-activity-stop`
- `composer-activity-strip`
- `composer-activity-toggle`
- `composer-adapter-switch-blocked-${…}`
- `composer-add-aside`
- `composer-add-ask-side`
- `composer-add-command`
- `composer-app-command-item-${…}`
- `composer-attachment-preview`
- `composer-attachments`
- `composer-audience`
- `composer-bot-item-${…}`
- `composer-branch-create`
- `composer-branch-manage`
- `composer-branch-menu`
- `composer-branch-more`
- `composer-branch-retry`
- `composer-branch-worktree-${…}`
- `composer-busy-worktree`
- `composer-capture-tile`
- `composer-catch-up`
- `composer-catch-up-ask`
- `composer-catch-up-hide`
- `composer-catch-up-points`
- `composer-chip-${…}`
- `composer-command-item-${…}`
- `composer-computer`
- `composer-computer-continue`
- `composer-computer-dismiss`
- `composer-computer-stop`
- `composer-computer-strip`
- `composer-context-breakdown-bar`
- `composer-context-category-${…}`
- `composer-context-compact`
- `composer-context-header`
- `composer-context-overhead`
- `composer-disk`
- `composer-disk-free-up`
- `composer-draft-strip`
- `composer-dropzone`
- `composer-file-notes`
- `composer-file-reference`
- `composer-file-reference-input`
- `composer-file-reference-remove`
- `composer-folder-menu`
- `composer-folder-option-${…}`
- `composer-folder-picker`
- `composer-folder-worktree-note`
- `composer-input-folder-option`
- `composer-input-folders`
- `composer-left-note`
- `composer-limit`
- `composer-limit-continue`
- `composer-limit-resume`
- `composer-limit-switch`
- `composer-limit-wait`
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
- `composer-model-picker`
- `composer-model-search`
- `composer-note-add`
- `composer-note-edit`
- `composer-note-remove-${…}`
- `composer-notes-remove-${…}`
- `composer-pasted-key`
- `composer-pasted-key-dismiss`
- `composer-pasted-key-paste`
- `composer-pasted-key-review`
- `composer-pasted-key-save`
- `composer-permission-announcement`
- `composer-permission-planning-note`
- `composer-permission-popover`
- `composer-permission-section`
- `composer-permission-slider`
- `composer-provider-blocked`
- `composer-quote-text`
- `composer-reference-file`
- `composer-restart`
- `composer-restart-continue`
- `composer-run-on`
- `composer-run-on-${…}`
- `composer-run-on-menu`
- `composer-selected-text`
- `composer-set-aside`
- `composer-signed-out`
- `composer-signed-out-cancel`
- `composer-signed-out-continue`
- `composer-signed-out-page`
- `composer-signed-out-sign-in`
- `composer-task-remove`
- `composer-task-tile`
- `composer-temporary`
- `composer-tuning-warning`
- `composer-tuning-warning-cancel`
- `composer-tuning-warning-confirm`
- `composer-tuning-warning-suppress`
- `composer-unsent-copy`
- `composer-unsent-discard`
- `composer-unsent-reason`
- `composer-unsent-restore`
- `composer-unsent-unsaved`
- `composer-where`
- `composer-worktree-busy`
- `composer-worktree-commands`
- `composer-worktree-contents`
- `composer-worktree-copy`
- `composer-worktree-file-${…}`
- `composer-worktree-open-folder`
- `composer-worktree-retry`
- `composer-worktree-run`
- `composer-worktree-suggestion`

## automations (91)

- `automations-condition-${…}`
- `automations-condition-add-${…}`
- `automations-condition-remove-${…}`
- `automations-describe`
- `automations-describe-back`
- `automations-describe-draft`
- `automations-describe-input`
- `automations-describe-open-editor`
- `automations-describe-retry`
- `automations-details-not-found`
- `automations-details-overview`
- `automations-details-run`
- `automations-details-step-${…}`
- `automations-details-toggle`
- `automations-draft-preview`
- `automations-editor`
- `automations-editor-cancel`
- `automations-editor-issue-${…}`
- `automations-editor-issues`
- `automations-editor-project`
- `automations-editor-project-`
- `automations-editor-project-all`
- `automations-editor-save`
- `automations-empty`
- `automations-empty-describe`
- `automations-empty-new`
- `automations-file-item${…}`
- `automations-first-try`
- `automations-first-try-run`
- `automations-group-`
- `automations-if-add-condition-${…}`
- `automations-if-add-otherwise-${…}`
- `automations-if-match-all`
- `automations-if-match-any`
- `automations-if-remove-otherwise-${…}`
- `automations-library`
- `automations-loop-max-${…}`
- `automations-loop-recipe-${…}`
- `automations-older-runs`
- `automations-parallel-add-branch-${…}`
- `automations-parallel-branch-${…}`
- `automations-parallel-branch-remove-${…}`
- `automations-parallel-recipe-${…}`
- `automations-quick-`
- `automations-recent-runs`
- `automations-recipe-root`
- `automations-repeat-concurrency-${…}`
- `automations-repeat-concurrency-caveat-${…}`
- `automations-repeat-concurrency-mode-${…}`
- `automations-repeat-items-${…}`
- `automations-repeat-items-picker-${…}`
- `automations-repeat-kind-${…}`
- `automations-retry-attempts-${…}`
- `automations-retry-recipe-${…}`
- `automations-retry-warning-${…}`
- `automations-run-cancel`
- `automations-run-change`
- `automations-run-error`
- `automations-run-load`
- `automations-run-not-found`
- `automations-run-report`
- `automations-run-timeline`
- `automations-run-upcoming-${…}`
- `automations-runs`
- `automations-runs-empty`
- `automations-runs-overview`
- `automations-runs-row-${…}`
- `automations-section-describe`
- `automations-section-details`
- `automations-sidebar`
- `automations-sidebar-new`
- `automations-sidebar-row-project-`
- `automations-sidebar-row-status`
- `automations-skill-item${…}`
- `automations-step-${…}`
- `automations-step-above-`
- `automations-step-config-${…}`
- `automations-step-delete-`
- `automations-step-delete-confirm-${…}`
- `automations-step-down-`
- `automations-step-inside-${…}`
- `automations-step-issues-${…}`
- `automations-step-menu-`
- `automations-step-setup-`
- `automations-step-up-`
- `automations-trigger-`
- `automations-webhook-${…}`
- `automations-when`
- `automations-when-add`
- `automations-when-add-`
- `automations-when-add-menu`

## artifact (88)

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
- `artifact-compare`
- `artifact-copy-link`
- `artifact-draft-changes`
- `artifact-draft-loading-retry`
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
- `artifact-library-capture-files-retry`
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
- `artifact-library-loading-retry`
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
- `artifact-version-`
- `artifact-versions`
- `artifact-view-${…}`

## project (81)

- `project-activity-${…}`
- `project-avatar`
- `project-bots-add`
- `project-bots-empty`
- `project-bots-home-${…}`
- `project-bots-settings-${…}`
- `project-clone`
- `project-clone-change`
- `project-clone-folder`
- `project-clone-url`
- `project-consult`
- `project-folders`
- `project-folders-loading-retry`
- `project-folders-retry`
- `project-hide-${…}`
- `project-instructions`
- `project-instructions-budget`
- `project-instructions-cancel`
- `project-instructions-followed`
- `project-instructions-input`
- `project-instructions-keep`
- `project-instructions-load-retry`
- `project-instructions-loading-retry`
- `project-instructions-open`
- `project-instructions-own`
- `project-instructions-retry`
- `project-instructions-share-own`
- `project-instructions-text`
- `project-instructions-use-latest`
- `project-instructions-waiting`
- `project-join-link`
- `project-knowledge`
- `project-knowledge-add`
- `project-knowledge-input`
- `project-knowledge-load-retry`
- `project-knowledge-own`
- `project-knowledge-remove-${…}`
- `project-library`
- `project-match-`
- `project-memory-edit`
- `project-memory-off`
- `project-menu-${…}`
- `project-more-${…}`
- `project-note-`
- `project-note-edit-`
- `project-note-lost`
- `project-pin-${…}`
- `project-remote-bot-${…}`
- `project-reveal-${…}`
- `project-rule-`
- `project-session-`
- `project-session-${…}`
- `project-settings-retry`
- `project-shared-bot-voice`
- `project-sharing-retry`
- `project-sign-in`
- `project-status-${…}`
- `project-task-${…}`
- `project-task-loading-retry`
- `project-task-new`
- `project-task-retry`
- `project-voice`
- `project-worker`
- `project-workers`
- `project-workers-access`
- `project-workers-access-${…}`
- `project-workers-add`
- `project-workers-check-${…}`
- `project-workers-empty`
- `project-workers-grant-${…}`
- `project-workers-loading-retry`
- `project-workers-member-${…}`
- `project-workers-menu-${…}`
- `project-workers-refresh`
- `project-workers-retire-${…}`
- `project-workers-row-${…}`
- `project-workers-section`
- `project-workers-update`
- `project-workers-update-${…}`
- `project-working`
- `project-working-all`

## cloud (80)

- `cloud-access-ended`
- `cloud-away`
- `cloud-issues-comment-${…}`
- `cloud-issues-comment-error`
- `cloud-issues-comment-input`
- `cloud-issues-comment-submit`
- `cloud-issues-comments`
- `cloud-issues-comments-retry`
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
- `cloud-issues-detail-retry`
- `cloud-issues-edit-`
- `cloud-issues-edit-assignee`
- `cloud-issues-edit-cancel`
- `cloud-issues-edit-error`
- `cloud-issues-edit-save`
- `cloud-issues-edit-status`
- `cloud-issues-pick-error`
- `cloud-issues-read-`
- `cloud-join-open`
- `cloud-menu`
- `cloud-saved-notice`
- `cloud-saved-sign-in`
- `cloud-sign-in`
- `cloud-sign-out`
- `cloud-sign-out-confirm`
- `cloud-sign-out-everywhere`
- `cloud-sync-loading-retry`
- `cloud-team-action-cancel`
- `cloud-team-action-confirm`
- `cloud-team-action-dialog`
- `cloud-team-action-error`
- `cloud-team-copy-`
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
- `cloud-team-load-error`
- `cloud-team-loading`
- `cloud-team-loading-retry`
- `cloud-team-manage-${…}`
- `cloud-team-member-${…}`
- `cloud-team-pending-${…}`
- `cloud-team-preview-local`
- `cloud-team-preview-shared`
- `cloud-team-private-notes`
- `cloud-team-remove-${…}`
- `cloud-team-replace-`
- `cloud-team-retry`
- `cloud-team-self`
- `cloud-team-settings`
- `cloud-team-setup`
- `cloud-team-share-instructions`
- `cloud-team-successor`
- `cloud-team-transfer-${…}`
- `cloud-team-withdraw-${…}`

## tasks (77)

- `tasks-board-loading`
- `tasks-board-loading-retry`
- `tasks-board-retry`
- `tasks-edit-body`
- `tasks-edit-priority`
- `tasks-edit-project`
- `tasks-edit-status-`
- `tasks-empty-clear`
- `tasks-filter-options-project`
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
- `tasks-github-remotes-loading-retry`
- `tasks-github-remotes-retry`
- `tasks-github-report-copy-${…}`
- `tasks-github-report-dialog`
- `tasks-github-report-retry`
- `tasks-github-report-row-${…}`
- `tasks-github-token`
- `tasks-github-token-dialog`
- `tasks-github-unlink-dialog`
- `tasks-label-ask`
- `tasks-label-create`
- `tasks-label-opt-${…}`
- `tasks-new-avatar`
- `tasks-new-project`
- `tasks-new-title`
- `tasks-quick-change-project`
- `tasks-quick-clear`
- `tasks-quick-drop-`
- `tasks-quick-line-`
- `tasks-quick-match-`
- `tasks-quick-one`
- `tasks-quick-project`
- `tasks-quick-project-`
- `tasks-quick-remove-`
- `tasks-read`
- `tasks-read-delete`
- `tasks-read-dependency-`
- `tasks-read-source`
- `tasks-read-start`
- `tasks-shared-`
- `tasks-shared-${…}`
- `tasks-shared-menu-`
- `tasks-sidebar-edit-${…}`
- `tasks-sidebar-empty`
- `tasks-sidebar-loading`
- `tasks-sidebar-loading-retry`
- `tasks-sidebar-no-match`
- `tasks-sidebar-retry`
- `tasks-sidebar-row-project-${…}`
- `tasks-sidebar-start-${…}`

## bot (64)

- `bot-answer`
- `bot-audience`
- `bot-audience-open-workers`
- `bot-audience-workers-retry`
- `bot-cancel`
- `bot-edit-cancel`
- `bot-edit-loading-retry`
- `bot-edit-name`
- `bot-edit-provider`
- `bot-edit-reload`
- `bot-edit-save`
- `bot-edit-worker`
- `bot-exchange-${…}`
- `bot-mention-note`
- `bot-menu-${…}`
- `bot-menu-find`
- `bot-menu-memory`
- `bot-menu-model`
- `bot-menu-permissions`
- `bot-open-chat`
- `bot-provider`
- `bot-provider-${…}`
- `bot-purpose`
- `bot-remove`
- `bot-remove-${…}`
- `bot-request-answered`
- `bot-row-`
- `bot-scope`
- `bot-scope-all`
- `bot-scope-project`
- `bot-see-steps-${…}`
- `bot-session-${…}`
- `bot-setup`
- `bot-share-${…}`
- `bot-skill-${…}`
- `bot-skill-remove-${…}`
- `bot-skills`
- `bot-skills-add`
- `bot-skills-option-${…}`
- `bot-skills-retry`
- `bot-steps-bar`
- `bot-steps-close`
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
- `bot-turn-end`
- `bot-worker`
- `bot-working`
- `bot-workspace`

## shared (61)

- `shared-bot-ask`
- `shared-bot-audience`
- `shared-bot-edit-${…}`
- `shared-bot-edit-cancel`
- `shared-bot-edit-conflict`
- `shared-bot-edit-instructions`
- `shared-bot-edit-keep`
- `shared-bot-edit-loading-retry`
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
- `shared-bot-purpose`
- `shared-bot-readonly`
- `shared-bot-remove`
- `shared-bot-request-failed`
- `shared-bot-request-loading`
- `shared-bot-request-loading-retry`
- `shared-bot-request-retry`
- `shared-bot-send`
- `shared-bot-send-error`
- `shared-bot-settings-`
- `shared-bot-stop`
- `shared-bot-stopped`
- `shared-bot-view`
- `shared-bot-voice`
- `shared-bot-waiting`
- `shared-bot-waits-${…}`
- `shared-bots-loading-retry`
- `shared-bots-retry`
- `shared-bots-waiting`
- `shared-chat-settings`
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
- `shared-sessions-loading-retry`
- `shared-sessions-retry`
- `shared-steps-`
- `shared-tool-`
- `shared-transcript`

## worker (47)

- `worker-fix-`
- `worker-library-discard`
- `worker-library-kept`
- `worker-library-retry`
- `worker-library-unavailable`
- `worker-pair-again-dialog`
- `worker-pair-again-submit`
- `worker-projects-retry`
- `worker-providers-${…}`
- `worker-providers-dialog`
- `worker-providers-done`
- `worker-providers-refresh`
- `worker-providers-sign-in`
- `worker-providers-sign-in-cancel`
- `worker-session-ctx-archive`
- `worker-session-ctx-copy-id`
- `worker-session-ctx-pin`
- `worker-session-ctx-rename`
- `worker-session-ctx-tags`
- `worker-setup-close`
- `worker-setup-dialog`
- `worker-setup-discard-${…}`
- `worker-setup-done`
- `worker-setup-edit`
- `worker-setup-later`
- `worker-setup-menu-${…}`
- `worker-setup-name`
- `worker-setup-next`
- `worker-setup-personal`
- `worker-setup-prepare-help`
- `worker-setup-project-${…}`
- `worker-setup-provider-${…}`
- `worker-setup-remove-${…}`
- `worker-setup-resume-${…}`
- `worker-setup-retry`
- `worker-setup-signed-in`
- `worker-setup-step-${…}`
- `worker-setup-target`
- `worker-setup-try`
- `worker-setup-unfinished-${…}`
- `worker-setup-via-prepared`
- `worker-setup-via-ssh`
- `worker-setup-view-${…}`
- `worker-setup-who`
- `worker-setup-why-${…}`
- `worker-setup-without`
- `worker-try-`

## session (45)

- `session-action-project`
- `session-action-share`
- `session-handed-off-note`
- `session-menu-project`
- `session-menu-search`
- `session-menu-share`
- `session-menu-side-chat`
- `session-more`
- `session-move-again`
- `session-move-dismiss`
- `session-move-failed`
- `session-moved-note`
- `session-moved-open`
- `session-moving`
- `session-moving-cancel`
- `session-panel-activity-jump-${…}`
- `session-panel-activity-loading`
- `session-panel-activity-retry`
- `session-panel-activity-stop-${…}`
- `session-panel-agents`
- `session-panel-attachments-more`
- `session-panel-bookmark-jump`
- `session-panel-bookmark-remove`
- `session-panel-bookmarks`
- `session-panel-context-file-${…}`
- `session-panel-launch-all`
- `session-panel-launch-restart-`
- `session-panel-launch-retry`
- `session-panel-launch-spinner-${…}`
- `session-panel-mentions-all`
- `session-panel-none`
- `session-panel-output-retry`
- `session-panel-output-running`
- `session-panel-section-prs`
- `session-panel-sections`
- `session-panel-skill-${…}`
- `session-panel-skills-manage`
- `session-panel-skills-retry`
- `session-panel-summary-pr-${…}`
- `session-panel-tasks-attachments`
- `session-panel-tasks-attachments-clear`
- `session-panel-tasks-error`
- `session-panel-tasks-loading`
- `session-panel-tasks-retry`
- `session-panel-workflow-phaseless`

## voice (42)

- `voice-audience`
- `voice-bar`
- `voice-bar-end`
- `voice-bar-mute`
- `voice-bar-open`
- `voice-caption`
- `voice-detail`
- `voice-dictation`
- `voice-dictation-discard`
- `voice-dictation-done`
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
- `voice-lines`
- `voice-mute`
- `voice-no-sound`
- `voice-open-microphone-settings`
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

## settings (36)

- `settings-`
- `settings-chat-chip-composer`
- `settings-chat-show-mentioned-files`
- `settings-chat-text-`
- `settings-config-conflicts-warning`
- `settings-free-up-space`
- `settings-keybinding-conflict-${…}`
- `settings-keybinding-record-${…}`
- `settings-keybinding-reset-${…}`
- `settings-keybinding-row-${…}`
- `settings-keybinding-steal-${…}`
- `settings-keybindings-group-${…}`
- `settings-keybindings-reset-all`
- `settings-load-retry`
- `settings-notify-`
- `settings-notify-attention-request-toggle`
- `settings-notify-delegated-chat-results-toggle`
- `settings-notify-plugin-toggle`
- `settings-notify-worktree-offers-toggle`
- `settings-pane-chat`
- `settings-pane-computer-use`
- `settings-pane-credentials`
- `settings-pane-external-clients`
- `settings-pane-general`
- `settings-pane-history`
- `settings-pane-notifications`
- `settings-pane-providers`
- `settings-pane-remote-access`
- `settings-pane-voice`
- `settings-provider-logo-`
- `settings-remote-access-port-tunnels-section`
- `settings-remote-access-quick-tunnel-section`
- `settings-request-toast-${…}`
- `settings-result-`
- `settings-search`
- `settings-updates-channel-retry`

## credentials (33)

- `credentials-accept-plaintext`
- `credentials-access`
- `credentials-access-read`
- `credentials-access-read_write`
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
- `credentials-loading-retry`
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

## run (32)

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
- `run-on-folders-retry`
- `run-on-input-${…}`
- `run-on-inputs`
- `run-on-location`
- `run-on-no-back`
- `run-on-origin-revision`
- `run-on-own-copy`
- `run-on-panel`
- `run-on-project-${…}`
- `run-on-retry`
- `run-on-revision-status`
- `run-on-revisions`
- `run-on-worker-revision`
- `run-state`
- `run-terminal-${…}`

## sessions (32)

- `sessions-archive-cancel`
- `sessions-archive-linked-files`
- `sessions-archive-lost-files`
- `sessions-ctx-copy-id`
- `sessions-ctx-fork`
- `sessions-discard-confirm`
- `sessions-draft-row-title`
- `sessions-firstrun-join`
- `sessions-firstrun-projects`
- `sessions-import-back`
- `sessions-import-more-retry`
- `sessions-meta-card-delegated-by`
- `sessions-meta-card-fork-count`
- `sessions-meta-card-forked-from`
- `sessions-meta-card-label-${…}`
- `sessions-meta-card-provider`
- `sessions-meta-card-started-by`
- `sessions-meta-card-still-runs`
- `sessions-meta-card-temporary`
- `sessions-meta-card-title`
- `sessions-row-hint`
- `sessions-row-holder`
- `sessions-row-limit`
- `sessions-row-moved`
- `sessions-row-provider-logo`
- `sessions-status-filter-${…}`
- `sessions-tag-popover-error`
- `sessions-welcome-no-project`
- `sessions-welcome-project-${…}`
- `sessions-welcome-tasks-all`
- `sessions-welcome-tasks-retry`
- `sessions-welcome-tile`

## workspace (31)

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
- `workspace-close-files`
- `workspace-close-others`
- `workspace-close-tab`
- `workspace-keep-tab`
- `workspace-more-${…}`
- `workspace-more-search`
- `workspace-pane-close-${…}`
- `workspace-pane-launch-all-${…}`
- `workspace-pane-launch-retry-${…}`
- `workspace-pane-open-url-${…}`
- `workspace-pane-reopen`
- `workspace-pane-set-up-launch-${…}`
- `workspace-picker-launch-all`
- `workspace-picker-launch-retry`
- `workspace-picker-launch-stop-${…}`
- `workspace-picker-recent-${…}`
- `workspace-picker-reopen`
- `workspace-picker-set-up-launch`
- `workspace-tab-state-${…}`
- `workspace-tab-title-${…}`
- `workspace-tab-unsaved-${…}`

## hand (27)

- `hand-off-change`
- `hand-off-check-again`
- `hand-off-check-close`
- `hand-off-check-dialog`
- `hand-off-check-reading-retry`
- `hand-off-checking`
- `hand-off-checking-retry`
- `hand-off-clone`
- `hand-off-folder`
- `hand-off-keep-here`
- `hand-off-kept`
- `hand-off-kept-undo-${…}`
- `hand-off-landing`
- `hand-off-list-`
- `hand-off-next-step`
- `hand-off-person-note`
- `hand-off-project-clone`
- `hand-off-provider-${…}`
- `hand-off-recheck`
- `hand-off-reconnect`
- `hand-off-stays`
- `hand-off-to-${…}`
- `hand-off-unknown-target`
- `hand-off-unseen`
- `hand-off-unsent`
- `hand-off-unsent-files`
- `hand-off-withdraws`

## skills (27)

- `skills-browse-catalog-empty`
- `skills-browse-catalog-unavailable`
- `skills-browse-loading`
- `skills-browse-manifest-error`
- `skills-browse-manifest-retry`
- `skills-browse-no-results`
- `skills-browse-registry-retry`
- `skills-browse-search`
- `skills-browse-search-error`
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
- `skills-section-probe-retry`
- `skills-section-skill-name-input`
- `skills-section-skill-option-${…}`
- `skills-section-skill-picker-empty`
- `skills-section-skill-picker-spinner`
- `skills-section-source`
- `skills-section-source-error`
- `skills-uninstall-confirm-${…}`

## review (26)

- `review-commit-done`
- `review-commit-end`
- `review-commit-error`
- `review-commit-hint`
- `review-commit-push`
- `review-commit-push-again`
- `review-commit-rewrite`
- `review-commit-source`
- `review-create-pr`
- `review-diff-retry`
- `review-file-status-${…}`
- `review-file-toolbar-stat`
- `review-folder-${…}`
- `review-generated-${…}`
- `review-group-${…}`
- `review-group-files`
- `review-load-error`
- `review-load-retry`
- `review-note-${…}`
- `review-note-edit-${…}`
- `review-note-remove-${…}`
- `review-notes-apart`
- `review-notes-hint`
- `review-rebase-close`
- `review-rebase-stopped`
- `review-session-diff-fallback`

## approval (23)

- `approval-address`
- `approval-approve`
- `approval-before`
- `approval-close`
- `approval-decline`
- `approval-duration`
- `approval-ended`
- `approval-every-session`
- `approval-grantee`
- `approval-ids`
- `approval-new-key`
- `approval-open-session`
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

## published (23)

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
- `published-loading-retry`
- `published-new-folder`
- `published-note`
- `published-restore-${…}`
- `published-retry`
- `published-submit`
- `published-version-${…}`

## computer (17)

- `computer-use-app-${…}`
- `computer-use-apps-empty`
- `computer-use-apps-loading-retry`
- `computer-use-apps-retry`
- `computer-use-enabled`
- `computer-use-helper`
- `computer-use-loading-retry`
- `computer-use-model`
- `computer-use-model-popover`
- `computer-use-model-same`
- `computer-use-model-trigger`
- `computer-use-open-${…}`
- `computer-use-remove-${…}`
- `computer-use-retry`
- `computer-use-setup`
- `computer-use-try-again`
- `computer-use-unsupported`

## editor (17)

- `editor-comment-widget-ask`
- `editor-comment-widget-cancel`
- `editor-comment-widget-notice`
- `editor-comment-widget-remove`
- `editor-context-menu`
- `editor-find`
- `editor-line-question-retry-${…}`
- `editor-line-questions`
- `editor-note-add-${…}`
- `editor-note-remove-${…}`
- `editor-references-panel`
- `editor-references-panel-close`
- `editor-references-row-${…}`
- `editor-retry`
- `editor-tab`
- `editor-tab-deleted-on-disk`
- `editor-tab-readonly`

## external (17)

- `external-clients-access`
- `external-clients-access-control`
- `external-clients-access-read`
- `external-clients-add`
- `external-clients-answer-prompts`
- `external-clients-done`
- `external-clients-form`
- `external-clients-key`
- `external-clients-loading-retry`
- `external-clients-mode`
- `external-clients-name`
- `external-clients-project-${…}`
- `external-clients-retry`
- `external-clients-revoke-${…}`
- `external-clients-row-${…}`
- `external-session-branch`
- `external-session-worktree`

## share (15)

- `share-access`
- `share-audience`
- `share-cancel`
- `share-dialog`
- `share-error`
- `share-load-error`
- `share-load-retry`
- `share-loading`
- `share-loading-retry`
- `share-member-${…}`
- `share-member-list`
- `share-no-members`
- `share-stop`
- `share-submit`
- `share-title-note`

## url (15)

- `url-recent-${…}`
- `url-retry-page`
- `url-server-${…}`
- `url-tab-body-blank`
- `url-tab-body-failed`
- `url-tab-body-invalid`
- `url-tab-body-loaded`
- `url-tab-body-pending`
- `url-tab-body-rejected`
- `url-tab-body-stopped`
- `url-tab-dns-notice`
- `url-tab-dns-retry`
- `url-tab-instance-${…}`
- `url-tab-retry`
- `url-tab-toolbar`

## title (13)

- `title-bar-actions`
- `title-bar-appearance`
- `title-bar-more-advisor`
- `title-bar-more-shortcuts`
- `title-bar-update`
- `title-bar-update-app`
- `title-bar-update-cli-`
- `title-bar-update-dot`
- `title-bar-update-losses`
- `title-bar-update-menu`
- `title-bar-update-settings`
- `title-bar-update-wait`
- `title-bar-workspace`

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

## viewer (12)

- `viewer-csv-source`
- `viewer-menu`
- `viewer-retry`
- `viewer-shell`
- `viewer-shell-copy-path`
- `viewer-shell-open`
- `viewer-shell-reveal-finder`
- `viewer-unsupported`
- `viewer-unsupported-card`
- `viewer-unsupported-icon-chip`
- `viewer-unsupported-open`
- `viewer-unsupported-reveal`

## cleanup (11)

- `cleanup-`
- `cleanup-cancel`
- `cleanup-daily`
- `cleanup-days`
- `cleanup-delete`
- `cleanup-enable`
- `cleanup-limit-`
- `cleanup-loading-retry`
- `cleanup-now`
- `cleanup-preview`
- `cleanup-retry`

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

## search (11)

- `search-card-plain-body`
- `search-palette-artifact-row-${…}`
- `search-palette-bookmark-row-${…}`
- `search-palette-bot-row-${…}`
- `search-palette-conversation-row-${…}`
- `search-palette-footer`
- `search-palette-loading`
- `search-palette-project-row-${…}`
- `search-palette-retry`
- `search-palette-retry-sessions`
- `search-palette-symbol-row-${…}`

## consult (10)

- `consult-build-revision`
- `consult-draft`
- `consult-draft-${…}`
- `consult-draft-remove`
- `consult-drafts-retry`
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

## directory (9)

- `directory-picker-browse`
- `directory-picker-crumb-`
- `directory-picker-load-error-${…}`
- `directory-picker-node-empty-${…}`
- `directory-picker-node-loading-${…}`
- `directory-picker-path-input`
- `directory-picker-picked`
- `directory-picker-retry-${…}`
- `directory-picker-selected-path`

## git (9)

- `git-conflict-file-${…}`
- `git-dismiss-push`
- `git-merge-ask`
- `git-merge-cancel`
- `git-new-branch-cancel`
- `git-new-branch-start-option-${…}`
- `git-rename-cancel`
- `git-submenu-open-session`
- `git-submenu-rebase`

## remote (9)

- `remote-access-awake-retry`
- `remote-access-device-remove-${…}`
- `remote-access-device-remove-confirm`
- `remote-access-devices-loading-retry`
- `remote-access-devices-retry`
- `remote-access-keep-awake`
- `remote-access-port-tunnel-stop-${…}`
- `remote-access-tunnel-retry`
- `remote-consult-reload`

## html (8)

- `html-find`
- `html-open-in-browser`
- `html-preview-${…}`
- `html-preview-frame`
- `html-preview-result`
- `html-reload`
- `html-retry`
- `html-save`

## sidebar (8)

- `sidebar-account-initial`
- `sidebar-empty-action`
- `sidebar-filter-clear`
- `sidebar-offline`
- `sidebar-quick-task`
- `sidebar-retry`
- `sidebar-usage-details`
- `sidebar-usage-refresh`

## device (7)

- `device-check-${…}`
- `device-code`
- `device-trust-cancel`
- `device-trust-confirm`
- `device-trust-dialog`
- `device-trust-error`
- `device-waiting-${…}`

## free (7)

- `free-space-can-go`
- `free-space-cancel`
- `free-space-check`
- `free-space-delete`
- `free-space-dialog`
- `free-space-retry`
- `free-space-stay`

## image (7)

- `image-context-menu`
- `image-copy`
- `image-lightbox-counter`
- `image-lightbox-current`
- `image-lightbox-next`
- `image-lightbox-prev`
- `image-select`

## my (7)

- `my-instructions-edit`
- `my-work-assignment-${…}`
- `my-work-edit-${…}`
- `my-work-match-`
- `my-work-memory`
- `my-work-retry`
- `my-work-today-${…}`

## request (7)

- `request-toast-${…}`
- `request-toast-command`
- `request-toast-failed-${…}`
- `request-toast-later`
- `request-toast-open-session`
- `request-toast-pick-${…}`
- `request-toast-waiting`

## automation (6)

- `automation-key-`
- `automation-news`
- `automation-news-${…}`
- `automation-recommender-copy-`
- `automation-recommender-loading`
- `automation-recommender-retry`

## daemon (6)

- `daemon-add-error`
- `daemon-add-insecure`
- `daemon-add-storage-error`
- `daemon-dialog-cancel`
- `daemon-pair-insecure`
- `daemon-pair-unreachable`

## files (6)

- `files-change-${…}`
- `files-changed`
- `files-changes`
- `files-results`
- `files-retry`
- `files-search-retry`

## handoff (6)

- `handoff-${…}`
- `handoff-approve-${…}`
- `handoff-decline-${…}`
- `handoff-declined`
- `handoff-offline`
- `handoff-reload`

## offer (6)

- `offer-banner`
- `offer-check`
- `offer-dismiss`
- `offer-hand-off-again`
- `offer-take-back`
- `offer-try-again`

## task (6)

- `task-open-session-${…}`
- `task-result-dismiss`
- `task-result-retry`
- `task-sessions`
- `task-start-`
- `task-start-${…}`

## credential (5)

- `credential-decline-`
- `credential-review-`
- `credential-toast-later`
- `credential-toast-open`
- `credential-toast-review`

## embed (5)

- `embed-agent`
- `embed-file`
- `embed-file-retry`
- `embed-find-result-${…}`
- `embed-find-results`

## preview (5)

- `preview-body-tunnel-failed`
- `preview-instance-${…}`
- `preview-tunnel-pending`
- `preview-tunnel-retry`
- `preview-url-clear-cache`

## terminal (5)

- `terminal-bottom`
- `terminal-clear`
- `terminal-new-session`
- `terminal-quote`
- `terminal-selection`

## toast (5)

- `toast-description`
- `toast-details-body`
- `toast-details-close`
- `toast-details-copy`
- `toast-details-dialog`

## account (4)

- `account-add-worker`
- `account-attention`
- `account-sign-in`
- `account-worker-`

## advisor (4)

- `advisor-check-`
- `advisor-detail-`
- `advisor-setup`
- `advisor-surface-pick`

## csv (4)

- `csv-add-comment`
- `csv-edit-comment`
- `csv-note-${…}`
- `csv-row-`

## error (4)

- `error-state-copy`
- `error-state-reload`
- `error-state-retry`
- `error-state-root`

## file (4)

- `file-picker-row-${…}`
- `file-tree-collapse-all`
- `file-tree-keep-open-${…}`
- `file-tree-retry-${…}`

## instruction (4)

- `instruction-changes`
- `instruction-changes-retry`
- `instruction-dismiss`
- `instruction-notice`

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

## named (4)

- `named-tunnel-change`
- `named-tunnel-clear-config`
- `named-tunnel-clear-confirm`
- `named-tunnel-toggle`

## overview (4)

- `overview-artifact-${…}`
- `overview-artifacts`
- `overview-artifacts-loading-retry`
- `overview-artifacts-retry`

## pairing (4)

- `pairing-address-copy`
- `pairing-cancel`
- `pairing-code`
- `pairing-code-copy`

## provider (4)

- `provider-check-retry`
- `provider-docs-`
- `provider-open-sign-in-`
- `provider-setup-`

## quit (4)

- `quit-cancel`
- `quit-close-window`
- `quit-now`
- `quit-question`

## restart (4)

- `restart-notice`
- `restart-notice-close`
- `restart-notice-continue`
- `restart-notice-open-${…}`

## tool (4)

- `tool-card-path-open`
- `tool-request`
- `tool-result-expand-full`
- `tool-result-image-${…}`

## trusted (4)

- `trusted-device-remove`
- `trusted-devices-failed`
- `trusted-devices-loading-retry`
- `trusted-devices-retry`

## bots (3)

- `bots-back`
- `bots-loading-retry-${…}`
- `bots-retry-${…}`

## content (3)

- `content-card`
- `content-card-boot-cover`
- `content-card-boot-spinner`

## draft (3)

- `draft-publish`
- `draft-reader`
- `draft-reader-still`

## env (3)

- `env-key-save`
- `env-key-skip`
- `env-key-value`

## gate (3)

- `gate-head-eyebrow`
- `gate-head-tile`
- `gate-head-title`

## output (3)

- `output-menu`
- `output-new-session`
- `output-scroll-end`

## pasted (3)

- `pasted-text-insert`
- `pasted-text-preview`
- `pasted-text-retry`

## setup (3)

- `setup-advisor-project`
- `setup-advisor-project-${…}`
- `setup-advisor-sidebar-section-${…}`

## shortcuts (3)

- `shortcuts-cheat-sheet`
- `shortcuts-cheat-sheet-group-${…}`
- `shortcuts-cheat-sheet-row-${…}`

## tunnel (3)

- `tunnel-recheck-verify`
- `tunnel-url-copy-ready`
- `tunnel-url-copy-unreachable`

## app (2)

- `app-shell-root`
- `app-waiting-daemon`

## comment (2)

- `comment-jump-`
- `comment-remove-`

## dialog (2)

- `dialog-close`
- `dialog-resize-grabber-${…}`

## diff (2)

- `diff-open-file`
- `diff-tab-retry`

## home (2)

- `home-overview`
- `home-sign-in`

## idle (2)

- `idle-compaction-${…}`
- `idle-compaction-enabled`

## launch (2)

- `launch-copy-unsent`
- `launch-retry`

## markdown (2)

- `markdown`
- `markdown-preview-link`

## md (2)

- `md-note-add-${…}`
- `md-note-marker-${…}`

## news (2)

- `news`
- `news-${…}`

## reading (2)

- `reading-bar`
- `reading-stop`

## refused (2)

- `refused-key-later`
- `refused-key-replace`

## save (2)

- `save-instructions`
- `save-team-instructions`

## smart (2)

- `smart-action-instruction-append`
- `smart-action-instruction-new-session`

## tour (2)

- `tour-open`
- `tour-skip-btn`

## unsaved (2)

- `unsaved-archive-confirm`
- `unsaved-move-confirm`

## usage (2)

- `usage-logo-`
- `usage-provider-`

## welcome (2)

- `welcome-project-create`
- `welcome-project-search`

## assigned (1)

- `assigned`

## away (1)

- `away-session`

## capture (1)

- `capture-region`

## column (1)

- `column-guest`

## confirm (1)

- `confirm-dialog`

## delete (1)

- `delete-`

## ended (1)

- `ended-sessions`

## fork (1)

- `fork-history-toggle`

## hide (1)

- `hide-sidebar-button`

## knowledge (1)

- `knowledge-audience`

## linked (1)

- `linked-chat-${…}`

## menu (1)

- `menu-`

## needs (1)

- `needs-you-${…}`

## new (1)

- `new-session-initialization-retry`

## permission (1)

- `permission-mode-mismatch`

## picked (1)

- `picked-note`

## picker (1)

- `picker-usage`

## plaintext (1)

- `plaintext-consent`

## publish (1)

- `publish-`

## remove (1)

- `remove-worker-replacement`

## retry (1)

- `retry-cloud-sync`

## saved (1)

- `saved-draft-${…}`

## show (1)

- `show-instructions`

## side (1)

- `side-chat-empty`

## start (1)

- `start-`

## step (1)

- `step-slider-thumb`

## tab (1)

- `tab-capture`

## thread (1)

- `thread-find-limit`

## transcript (1)

- `transcript-width-handle-${…}`

## trigger (1)

- `trigger-field-popover`

## unlink (1)

- `unlink-`

## user (1)

- `user-question`

## versions (1)

- `versions-retry`

## view (1)

- `view-header`

## web (1)

- `web-search-sources`
