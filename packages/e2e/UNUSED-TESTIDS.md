# e2e — test-ids not referenced by any test

_Generated 2026-12-14. Source: packages/ui/src data-testids (1263) minus e2e references
(619). Unused: 644._

> "Unused" means the test-id string isn't referenced in a Playwright locator or passed as a bare
> string to a helper. Some of these elements ARE exercised via role/text locators (e.g. permission
> buttons via getByRole), so this lists selector gaps, not necessarily untested behavior. `${…}`
> marks templated id families.

## chat (139)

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
- `chat-context-not-preserved-${…}`
- `chat-context-not-preserved-dismiss-${…}`
- `chat-degraded-continue`
- `chat-degraded-error`
- `chat-edit-raw`
- `chat-edit-unavailable`
- `chat-error-block`
- `chat-fileref-${…}`
- `chat-fileref-open-${…}`
- `chat-finished-${…}`
- `chat-finished-opener`
- `chat-footnote-link`
- `chat-history-spinner`
- `chat-image-${…}`
- `chat-image-zoom-dialog`
- `chat-image-zoom-image`
- `chat-image-zoom-trigger`
- `chat-later-boundary`
- `chat-later-spinner`
- `chat-link-copy`
- `chat-link-file-excerpt`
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
- `chat-step-repeat-${…}`
- `chat-step-text`
- `chat-task-stop-${…}`
- `chat-thought-${…}`
- `chat-thread-area`
- `chat-thread-fade-bottom`
- `chat-thread-fade-top`
- `chat-thread-load-error`
- `chat-thread-load-retry`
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
- `chat-turn-progress`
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
- `chat-workflow-phase-${…}`
- `chat-workflow-phase-toggle-${…}`
- `chat-workflow-phase-unassigned`
- `chat-workflow-rail`
- `chat-workflow-stale-banner-${…}`
- `chat-workflow-status-pill`
- `chat-workflow-upnext`
- `chat-workflow-upnext-${…}`
- `chat-workflow-upnext-toggle`

## automations (80)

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
- `automations-draft-preview`
- `automations-editor`
- `automations-editor-back`
- `automations-editor-cancel`
- `automations-editor-issues`
- `automations-editor-project`
- `automations-editor-project-${…}`
- `automations-editor-project-name`
- `automations-editor-save`
- `automations-empty-new`
- `automations-file-item${…}`
- `automations-if-add-condition-${…}`
- `automations-if-add-otherwise-${…}`
- `automations-if-match-all`
- `automations-if-match-any`
- `automations-if-remove-otherwise-${…}`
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
- `automations-run-again`
- `automations-run-cancel`
- `automations-run-not-found`
- `automations-run-repeat-${…}`
- `automations-run-step-${…}`
- `automations-run-timeline`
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

## composer (62)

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

## tasks (43)

- `tasks-board-close`
- `tasks-board-loading`
- `tasks-edit-body`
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
- `tasks-sidebar-edit-${…}`
- `tasks-sidebar-empty`
- `tasks-sidebar-loading`
- `tasks-sidebar-row-${…}`
- `tasks-sidebar-row-project-${…}`
- `tasks-sidebar-start-${…}`

## sessions (31)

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
- `sessions-more-menu`
- `sessions-row-fork-nest-2`
- `sessions-row-hint`
- `sessions-row-provider-logo`
- `sessions-scope-avatars`
- `sessions-scope-more`
- `sessions-scope-names`
- `sessions-scope-summary`
- `sessions-scope-tooltip`
- `sessions-section`
- `sessions-tag-filter-synthetic-${…}`
- `sessions-tag-popover-error`
- `sessions-welcome-recent-retry`
- `sessions-welcome-tasks`
- `sessions-welcome-tasks-retry`
- `sessions-welcome-tile`

## settings (31)

- `settings-about-homedir`
- `settings-chat-chip-composer`
- `settings-chat-history-turns`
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
- `settings-remote-access-port-tunnels-section`
- `settings-request-toast-${…}`

## session (25)

- `session-drop-workspace`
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
- `session-panel-workflow-phaseless`
- `session-tab-controls-${…}`
- `session-tab-ctx-close`
- `session-tab-ctx-fork`
- `session-tab-ctx-side-chat`
- `session-tab-hint-${…}`
- `session-tab-status-${…}`
- `session-tab-waiting-${…}`
- `session-tabs`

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

## daemon (9)

- `daemon-add-error`
- `daemon-add-insecure`
- `daemon-add-reachable`
- `daemon-add-retry`
- `daemon-add-storage-error`
- `daemon-add-unreachable`
- `daemon-dialog-cancel`
- `daemon-pair-insecure`
- `daemon-picker-fallback`

## shell (9)

- `shell-rail`
- `shell-rail-appearance`
- `shell-rail-automations-pending`
- `shell-rail-update`
- `shell-rail-update-app`
- `shell-rail-update-cli-${…}`
- `shell-rail-update-dot`
- `shell-rail-update-menu`
- `shell-rail-update-settings`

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

## run (7)

- `run-console-clear`
- `run-console-drawer`
- `run-console-drawer-toggle`
- `run-console-log-area`
- `run-console-log-lines`
- `run-console-resize`
- `run-terminal-${…}`

## image (6)

- `image-context-menu`
- `image-copy`
- `image-lightbox-counter`
- `image-lightbox-current`
- `image-lightbox-next`
- `image-lightbox-prev`

## automation (5)

- `automation-recommender-copy-${…}`
- `automation-recommender-evidence-toggle`
- `automation-recommender-loading`
- `automation-recommender-retry`
- `automation-recommender-tab-${…}`

## git (5)

- `git-branch-group-${…}`
- `git-new-branch-cancel`
- `git-new-branch-start-option-${…}`
- `git-rename-cancel`
- `git-submenu-rebase`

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

## error (4)

- `error-state-copy`
- `error-state-reload`
- `error-state-retry`
- `error-state-root`

## search (4)

- `search-card-plain-body`
- `search-palette-footer`
- `search-palette-loading`
- `search-palette-symbol-row-${…}`

## artifact (3)

- `artifact-card-open`
- `artifact-card-open-browser`
- `artifact-card-result`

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

## pairing (3)

- `pairing-code-copy`
- `pairing-generate-code`
- `pairing-regenerate-code`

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

## history (2)

- `history-release-${…}`
- `history-release-group`

## idle (2)

- `idle-compaction-${…}`
- `idle-compaction-enabled`

## md (2)

- `md-note-add-${…}`
- `md-note-marker-${…}`

## named (2)

- `named-tunnel-clear-config`
- `named-tunnel-toggle`

## pasted (2)

- `pasted-text-insert`
- `pasted-text-preview`

## project (2)

- `project-avatar`
- `project-avatar-check`

## remote (2)

- `remote-access-device-remove-${…}`
- `remote-access-port-tunnel-stop-${…}`

## request (2)

- `request-toast-${…}`
- `request-toast-session-group`

## smart (2)

- `smart-action-instruction-append`
- `smart-action-instruction-new-session`

## task (2)

- `task-result-dismiss`
- `task-result-retry`

## title (2)

- `title-bar-actions`
- `title-bar-workspace`

## confirm (1)

- `confirm-dialog`

## dialog (1)

- `dialog-resize-grabber-${…}`

## find (1)

- `find-in-path-error`

## new (1)

- `new-session-initialization-retry`

## permission (1)

- `permission-mode-mismatch`

## setup (1)

- `setup-advisor-sidebar-section-${…}`

## sidebar (1)

- `sidebar-collapse`

## step (1)

- `step-slider-thumb`

## thread (1)

- `thread-find-limit`

## transcript (1)

- `transcript-width-handle-${…}`

## trigger (1)

- `trigger-field-popover`

## usage (1)

- `usage-provider-${…}`

## web (1)

- `web-search-sources`

## welcome (1)

- `welcome-project-picker-no-project`
