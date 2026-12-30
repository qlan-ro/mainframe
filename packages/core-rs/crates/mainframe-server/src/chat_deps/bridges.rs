use super::*;

impl ProjectPaths for DaemonChatDeps {
    fn projects_get_path(&self, project_id: &str) -> Option<String> {
        let pid = project_id.to_string();
        match self.db.call_blocking(move |d| d.projects.get(&pid)) {
            Ok(project) => project.map(|p| p.path),
            Err(error) => {
                tracing::error!(%error, project_id, "chat project read failed");
                self.emit_event(DaemonEvent::Error {
                    chat_id: None,
                    error: error.to_string(),
                });
                None
            }
        }
    }
    fn bind_project_path(&self, chat_id: &str) -> Result<Option<String>, SeamError> {
        let id = chat_id.to_owned();
        self.db
            .call_blocking(move |db| db.chats.bind_project_path(&id))
            .map_err(SeamError::new)
    }
    fn release_private_forks(&self, project_id: &str) -> Result<Vec<String>, SeamError> {
        let id = project_id.to_owned();
        self.db
            .call_blocking(move |db| db.chats.release_private_forks(&id))
            .map_err(SeamError::new)
    }
    fn projects_remove(&self, project_id: &str) -> Result<(), SeamError> {
        let pid = project_id.to_string();
        self.db
            .call_blocking(move |d| d.projects.remove(&pid))
            .map_err(|err| {
                tracing::warn!(error = %err, project_id, "projects.remove failed");
                SeamError::new(err)
            })
    }
    fn path_exists(&self, path: &str) -> bool {
        std::path::Path::new(path).exists()
    }
    fn ensure_dir<'a>(&'a self, path: &'a str) -> BoxFuture<'a, ()> {
        let path = path.to_string();
        Box::pin(async move {
            if let Err(err) = tokio::fs::create_dir_all(&path).await {
                tracing::warn!(error = %err, path, "failed to create the chat's scratch directory");
            }
        })
    }
    fn kept_files_dir(&self, chat_id: &str) -> std::path::PathBuf {
        crate::own_files::kept_files_dir(&self.data_dir, chat_id)
    }
    fn fork_snapshots_dir(&self) -> String {
        self.data_dir
            .join("fork-snapshots")
            .to_string_lossy()
            .into_owned()
    }
    fn history_cache_dir(&self) -> String {
        self.data_dir
            .join("cache")
            .join("history")
            .to_string_lossy()
            .into_owned()
    }
}

impl EventEmitter for DaemonChatDeps {
    fn emit_event(&self, event: DaemonEvent) {
        // send() errors only when there are no WS subscribers — not fatal.
        let _ = self.broadcast.send(event);
    }

    fn tracker_remove_chat(&self, chat_id: &str) {
        self.background_tasks.remove_chat(chat_id);
    }
    fn tracker_list_live(&self, chat_id: &str) -> Vec<BackgroundTask> {
        self.background_tasks.list_live(chat_id)
    }
    fn tracker_end_all_running(&self, chat_id: &str) {
        self.background_tasks.end_all_running(chat_id);
    }
    fn workflow_runs_stop_all(&self, chat_id: &str) {
        self.claude_workflows.stop_all_running(chat_id);
    }
    fn workflow_runs_remove_chat(&self, chat_id: &str) {
        self.claude_workflows.remove_chat(chat_id);
    }
}

impl DaemonChatDeps {
    fn notification_snapshot(&self) -> Arc<mainframe_types::settings::NotificationConfig> {
        self.notification_config
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    /// Sends `msg`, late if the desktop is active and `still_waiting` is set.
    fn spawn_push(
        &self,
        msg: PushOut,
        still_waiting: Option<StillWaiting>,
        notice: Option<mainframe_services::push::RequestNotice>,
    ) {
        let push = Arc::clone(&self.push);
        let db = self.db.clone();
        tokio::spawn(async move {
            let message = push_message(&db, msg).await;
            match still_waiting {
                Some(still_waiting) => push.send_waiting(message, still_waiting, notice).await,
                None => push.send_push(message).await,
            }
        });
    }
}

/// The message for `msg`, which for a delegated child names both chats and
/// opens the one that lists the task.
async fn push_message(db: &Db, msg: PushOut) -> PushMessage {
    let needs = match msg.push_type.as_str() {
        "permission" => Some("needs permission"),
        "credential_request" => Some("needs your approval in Mainframe on your Mac"),
        "env_key_request" => Some("needs a key"),
        _ => None,
    };
    let delegated = match needs {
        // This DB await lets later pushes of other types arrive first; WS events are unaffected.
        Some(needs) => {
            crate::orchestration_deps::push::delegated_permission_push(db, &msg.chat_id, needs)
                .await
        }
        None => None,
    };
    let (body, data) = match delegated {
        Some(push) => (
            push.body,
            serde_json::json!({
                "chatId": push.open_chat_id,
                "taskChatId": msg.chat_id,
                "type": msg.push_type,
            }),
        ),
        None => (
            msg.body,
            serde_json::json!({ "chatId": msg.chat_id, "type": msg.push_type }),
        ),
    };
    PushMessage {
        title: msg.title,
        body,
        data,
        priority: if msg.priority == "high" {
            PushPriority::High
        } else {
            PushPriority::Default
        },
    }
}

impl Pusher for DaemonChatDeps {
    fn set_notification_config(&self, config: mainframe_types::settings::NotificationConfig) {
        *self
            .notification_config
            .write()
            .unwrap_or_else(|e| e.into_inner()) = Arc::new(config);
    }

    fn should_notify_permission(&self, tool_name: Option<&str>) -> bool {
        should_notify_permission(&self.notification_snapshot(), tool_name)
    }
    fn notify_task_complete(&self) -> bool {
        self.notification_snapshot().chat.task_complete
    }
    fn notify_session_error(&self) -> bool {
        self.notification_snapshot().chat.session_error
    }
    fn notify_attention_request(&self) -> bool {
        self.notification_snapshot().chat.attention_request
    }
    fn send_push(&self, msg: PushOut) {
        self.spawn_push(msg, None, None);
    }
    fn send_request(
        &self,
        msg: PushOut,
        waiting: StillWaiting,
        notice: mainframe_services::push::RequestNotice,
    ) {
        self.spawn_push(msg, Some(waiting), Some(notice));
    }
    fn send_ended(&self, msg: PushOut, still_unread: StillWaiting) {
        let push = Arc::clone(&self.push);
        let session = mainframe_services::push::EndedSession {
            chat_id: msg.chat_id.clone(),
            name: msg.title.clone(),
            failed: msg.push_type == "error",
        };
        let db = self.db.clone();
        tokio::spawn(async move {
            let message = push_message(&db, msg).await;
            push.send_ended(message, session, still_unread).await;
        });
    }
    fn send_push_while_waiting(&self, msg: PushOut, still_waiting: StillWaiting) {
        self.spawn_push(msg, Some(still_waiting), None);
    }
}

/// Bridges `AttachmentStore::list` (returns `StoredAttachmentMeta`) to the
/// context-tracker's `AttachmentLister` (wants `SessionAttachment`). The stored
/// meta is a structural superset of `SessionAttachment`; the projection drops
/// `materializedPath` and maps every other field across.
pub(super) struct AttachmentListerHandle {
    pub(super) store: Arc<AttachmentStore>,
}

impl AttachmentLister for AttachmentListerHandle {
    fn list<'a>(&'a self, chat_id: &'a str) -> BoxFuture<'a, Vec<SessionAttachment>> {
        Box::pin(async move {
            self.store
                .list(chat_id)
                .await
                .into_iter()
                .map(|m| SessionAttachment {
                    id: m.id,
                    name: m.name,
                    media_type: m.media_type,
                    size_bytes: m.size_bytes,
                    kind: match m.kind {
                        AttachmentKind::Image => SessionAttachmentKind::Image,
                        AttachmentKind::File => SessionAttachmentKind::File,
                    },
                    original_path: m.original_path,
                })
                .collect()
        })
    }
}
