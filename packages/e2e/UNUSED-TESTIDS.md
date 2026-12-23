# e2e — test-ids not referenced by any test

_Generated 2026-12-14. Source: packages/ui/src data-testids (1908) minus e2e references
(669). Unused: 1239._

> "Unused" means the test-id string isn't referenced in a Playwright locator or passed as a bare
> string to a helper. Some of these elements ARE exercised via role/text locators (e.g. permission
> buttons via getByRole), so this lists selector gaps, not necessarily untested behavior. `${…}`
> marks templated id families.

## chat (151)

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

## artifact (85)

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
- `artifact-copy-link`
- `artifact-draft-changes`
- `artifact-draft-open`
- `artifact-draft-result`
- `artifact-edit`
- `artifact-file`
- `artifact-file-${…}`
- `artifact-interactive`
- `artifact-latest`
- `artifact-library`
- `artifact-library-binary-edit-guard`
- `artifact-library-binary-preview`
- `artifact-library-capture-add-path`
- `artifact-library-capture-cancel`
- `artifact-library-capture-dir-${…}`
- `artifact-library-capture-entry-badge-${…}`
- `artifact-library-capture-entrypoint-${…}`
- `artifact-library-capture-error`
- `artifact-library-capture-file-${…}`
- `artifact-library-capture-files-error`
- `artifact-library-capture-manual-path`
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

## automations (83)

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
- `automations-sidebar-empty`
- `automations-sidebar-error`
- `automations-sidebar-loading`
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
- `automations-when-add`
- `automations-when-add-${…}`
- `automations-when-add-menu`

## composer (76)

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

## cloud (71)

- `cloud-access-ended`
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

## shared (64)

- `shared-bot-ask`
- `shared-bot-audience`
- `shared-bot-control-error`
- `shared-bot-controls`
- `shared-bot-create`
- `shared-bot-create-${…}`
- `shared-bot-create-audience`
- `shared-bot-create-cancel`
- `shared-bot-create-error`
- `shared-bot-create-name`
- `shared-bot-create-no-template`
- `shared-bot-create-no-worker`
- `shared-bot-create-over-ssh`
- `shared-bot-create-revision`
- `shared-bot-create-submit`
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
- `shared-bot-empty`
- `shared-bot-input`
- `shared-bot-loading`
- `shared-bot-lost`
- `shared-bot-offline`
- `shared-bot-open-${…}`
- `shared-bot-permission`
- `shared-bot-readonly`
- `shared-bot-remove`
- `shared-bot-send`
- `shared-bot-send-error`
- `shared-bot-settings-${…}`
- `shared-bot-settings-close`
- `shared-bot-settings-open-${…}`
- `shared-bot-stop`
- `shared-bot-view`
- `shared-bot-voice`
- `shared-bot-waiting`
- `shared-bots-waiting`
- `shared-home-${…}`
- `shared-project-${…}`
- `shared-projects`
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

## bot (56)

- `bot-cancel`
- `bot-edit-${…}`
- `bot-edit-cancel`
- `bot-edit-instructions`
- `bot-edit-memory`
- `bot-edit-open-${…}`
- `bot-edit-reload`
- `bot-edit-save`
- `bot-edit-worker`
- `bot-exchange-${…}`
- `bot-mention-note`
- `bot-menu-${…}`
- `bot-open-${…}`
- `bot-provider`
- `bot-provider-${…}`
- `bot-remove`
- `bot-remove-${…}`
- `bot-scope`
- `bot-share-${…}`
- `bot-skill-${…}`
- `bot-skill-remove-${…}`
- `bot-skills`
- `bot-skills-add`
- `bot-skills-option-${…}`
- `bot-skills-retry`
- `bot-template-copy-${…}`
- `bot-template-copy-cancel`
- `bot-template-copy-confirm`
- `bot-template-copy-dialog`
- `bot-template-copy-error`
- `bot-template-copy-name`
- `bot-template-copy-provider`
- `bot-template-copy-provider-${…}`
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
- `bot-templates-empty`
- `bot-templates-error`
- `bot-templates-list`
- `bot-templates-loading`
- `bot-templates-retry`
- `bot-templates-section`
- `bot-worker`
- `bot-workspace`

## project (48)

- `project-avatar`
- `project-bots-add`
- `project-bots-empty`
- `project-bots-home-${…}`
- `project-consult`
- `project-folders`
- `project-folders-retry`
- `project-hide-${…}`
- `project-instructions`
- `project-instructions-cancel`
- `project-instructions-input`
- `project-instructions-keep`
- `project-instructions-own`
- `project-instructions-retry`
- `project-instructions-share-own`
- `project-instructions-text`
- `project-instructions-use-latest`
- `project-instructions-waiting`
- `project-knowledge`
- `project-knowledge-add`
- `project-knowledge-confirm`
- `project-knowledge-input`
- `project-knowledge-own`
- `project-knowledge-remove-${…}`
- `project-library`
- `project-memory-edit`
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
- `project-workers-add`
- `project-workers-cancel`
- `project-workers-confirm`
- `project-workers-confirmation`
- `project-workers-grant-${…}`
- `project-workers-manage-${…}`
- `project-workers-refresh`
- `project-workers-retire-${…}`
- `project-workers-row-${…}`
- `project-workers-section`

## tasks (45)

- `tasks-board-loading`
- `tasks-board-retry`
- `tasks-edit-body`
- `tasks-edit-project`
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
- `tasks-github-report-copy-${…}`
- `tasks-github-report-dialog`
- `tasks-github-report-row-${…}`
- `tasks-github-token`
- `tasks-github-token-dialog`
- `tasks-github-unlink-dialog`
- `tasks-quick-feature`
- `tasks-quick-project`
- `tasks-shared-${…}`
- `tasks-sidebar-edit-${…}`
- `tasks-sidebar-empty`
- `tasks-sidebar-loading`
- `tasks-sidebar-row-project-${…}`
- `tasks-sidebar-start-${…}`

## worker (40)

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
- `worker-session-${…}`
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
- `worker-setup-next`
- `worker-setup-personal`
- `worker-setup-project`
- `worker-setup-project-${…}`
- `worker-setup-provider-${…}`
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
- `voice-key-cancel`
- `voice-key-dialog`
- `voice-key-remove-dialog`
- `voice-key-save`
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
- `voice-setup-error`
- `voice-setup-get-key`
- `voice-setup-key`
- `voice-setup-start`
- `voice-state`
- `voice-talk`
- `voice-unconfirmed`
- `voice-usage`

## settings (35)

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
- `settings-notify-plan-approval-toggle`
- `settings-notify-plugin-toggle`
- `settings-notify-tool-request-toggle`
- `settings-notify-user-question-toggle`
- `settings-notify-worktree-offers-toggle`
- `settings-pane-about`
- `settings-pane-chat`
- `settings-pane-external-clients`
- `settings-pane-keybindings`
- `settings-pane-notifications`
- `settings-pane-providers`
- `settings-pane-remote-access`
- `settings-pane-voice`
- `settings-remote-access-port-tunnels-section`
- `settings-request-toast-${…}`
- `settings-worker`

## run (28)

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
- `run-on-panel`
- `run-on-project-${…}`
- `run-on-revision-status`
- `run-on-revisions`
- `run-on-worker-revision`
- `run-terminal-${…}`

## sessions (24)

- `sessions-archive-cancel`
- `sessions-ctx-fork`
- `sessions-ctx-side-chat`
- `sessions-draft-row-title`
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

## published (21)

- `published-${…}`
- `published-add-comment`
- `published-cancel`
- `published-comment`
- `published-compare-file`
- `published-compare-version`
- `published-destination`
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

## session (21)

- `session-action-share`
- `session-handed-off-note`
- `session-moved-note`
- `session-moved-open`
- `session-panel-activity-jump-${…}`
- `session-panel-activity-stop-${…}`
- `session-panel-attachments-more`
- `session-panel-bookmark-jump`
- `session-panel-bookmark-remove`
- `session-panel-bookmarks`
- `session-panel-context-file-${…}`
- `session-panel-launch-spinner-${…}`
- `session-panel-mentions-all`
- `session-panel-none`
- `session-panel-section-prs`
- `session-panel-sections`
- `session-panel-summary-pr-${…}`
- `session-panel-tasks-attachments`
- `session-panel-tasks-attachments-clear`
- `session-panel-tasks-error`
- `session-panel-workflow-phaseless`

## workspace (18)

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
- `workspace-picker-recent-${…}`
- `workspace-tab-state-${…}`
- `workspace-tab-stop-${…}`
- `workspace-tab-title-${…}`
- `workspace-url-entry`
- `workspace-url-entry-input`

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

## share (13)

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

## hand (10)

- `hand-off-close`
- `hand-off-done`
- `hand-off-folder`
- `hand-off-next-step`
- `hand-off-person-note`
- `hand-off-project-clone`
- `hand-off-provider-${…}`
- `hand-off-retry`
- `hand-off-to-${…}`
- `hand-off-unknown-target`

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

## my (8)

- `my-instructions-edit`
- `my-work-assignment-${…}`
- `my-work-memory`
- `my-work-memory-cancel`
- `my-work-memory-save`
- `my-work-memory-text`
- `my-work-retry`
- `my-work-today-${…}`

## coordinator (7)

- `coordinator-name`
- `coordinator-provider`
- `coordinator-provider-${…}`
- `coordinator-replace`
- `coordinator-replace-cancel`
- `coordinator-replace-confirm`
- `coordinator-replace-open`

## device (7)

- `device-check-${…}`
- `device-code`
- `device-trust-cancel`
- `device-trust-confirm`
- `device-trust-dialog`
- `device-trust-error`
- `device-waiting-${…}`

## editor (7)

- `editor-comment-widget-send`
- `editor-context-menu`
- `editor-references-panel`
- `editor-references-panel-close`
- `editor-references-row-${…}`
- `editor-tab`
- `editor-tab-readonly`

## html (7)

- `html-location`
- `html-open-in-browser`
- `html-open-source`
- `html-preview-${…}`
- `html-preview-frame`
- `html-preview-result`
- `html-reload`

## image (6)

- `image-context-menu`
- `image-copy`
- `image-lightbox-counter`
- `image-lightbox-current`
- `image-lightbox-next`
- `image-lightbox-prev`

## remote (6)

- `remote-access-device-remove-${…}`
- `remote-access-device-remove-confirm`
- `remote-access-devices-retry`
- `remote-access-port-tunnel-stop-${…}`
- `remote-access-tunnel-retry`
- `remote-consult-reload`

## search (6)

- `search-card-plain-body`
- `search-palette-bot-row-${…}`
- `search-palette-footer`
- `search-palette-loading`
- `search-palette-project-row-${…}`
- `search-palette-symbol-row-${…}`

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

## handoff (5)

- `handoff-${…}`
- `handoff-approve-${…}`
- `handoff-decline-${…}`
- `handoff-declined`
- `handoff-reload`

## review (5)

- `review-commit-error`
- `review-file-status-${…}`
- `review-file-toolbar-stat`
- `review-load-error`
- `review-session-diff-fallback`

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

## offer (4)

- `offer-banner`
- `offer-dismiss`
- `offer-hand-off-again`
- `offer-take-back`

## sidebar (4)

- `sidebar-account-initial`
- `sidebar-footer`
- `sidebar-usage-details`
- `sidebar-usage-refresh`

## trusted (4)

- `trusted-device-remove`
- `trusted-devices-empty`
- `trusted-devices-failed`
- `trusted-devices-retry`

## content (3)

- `content-card`
- `content-card-boot-cover`
- `content-card-boot-spinner`

## file (3)

- `file-picker-loading`
- `file-tree-collapse-all`
- `file-tree-keep-open-${…}`

## gate (3)

- `gate-head-eyebrow`
- `gate-head-tile`
- `gate-head-title`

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

## tool (3)

- `tool-card-path-open`
- `tool-result-expand-full`
- `tool-result-image-${…}`

## tunnel (3)

- `tunnel-recheck-verify`
- `tunnel-url-copy-ready`
- `tunnel-url-copy-unreachable`

## app (2)

- `app-shell-root`
- `app-waiting-daemon`

## csv (2)

- `csv-note-add-${…}`
- `csv-note-marker-${…}`

## directory (2)

- `directory-picker-load-error-${…}`
- `directory-picker-node-loading-${…}`

## home (2)

- `home-overview`
- `home-sign-in`

## idle (2)

- `idle-compaction-${…}`
- `idle-compaction-enabled`

## md (2)

- `md-note-add-${…}`
- `md-note-marker-${…}`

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

## bots (1)

- `bots-retry-${…}`

## column (1)

- `column-guest`

## confirm (1)

- `confirm-dialog`

## dialog (1)

- `dialog-resize-grabber-${…}`

## draft (1)

- `draft-publish`

## embed (1)

- `embed-file`

## find (1)

- `find-in-path-error`

## hide (1)

- `hide-sidebar-button`

## instruction (1)

- `instruction-changes`

## knowledge (1)

- `knowledge-audience`

## linked (1)

- `linked-chat-${…}`

## needs (1)

- `needs-you-${…}`

## new (1)

- `new-session-initialization-retry`

## permission (1)

- `permission-mode-mismatch`

## retry (1)

- `retry-cloud-sync`

## show (1)

- `show-instructions`

## step (1)

- `step-slider-thumb`

## thread (1)

- `thread-find-limit`

## transcript (1)

- `transcript-width-handle-${…}`

## trigger (1)

- `trigger-field-popover`

## view (1)

- `view-header`

## web (1)

- `web-search-sources`
