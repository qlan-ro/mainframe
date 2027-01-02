use super::*;
use mainframe_types::sync::LockExt as _;
use std::collections::HashSet;

impl ChatManager {
    /// Refuses input and keeps queues still until [`release_work`](Self::release_work), or for `limit`.
    pub fn hold_work(&self, limit: std::time::Duration) {
        self.lifecycle.work_hold().hold(limit);
    }

    pub fn release_work(&self) {
        self.lifecycle.work_hold().release();
    }

    /// Resolves once nothing holds work back, at once when nothing does.
    pub async fn work_released(&self) {
        self.lifecycle.work_hold().ended().await;
    }

    /// Sends a message nobody would send again if it were refused.
    pub async fn send_agent_message(&self, chat_id: &str, text: &str) -> Result<(), SendError> {
        self.after_hold(|| self.send_message(chat_id, text, None, None))
            .await
    }

    pub(super) async fn after_hold<F>(&self, send: impl Fn() -> F) -> Result<(), SendError>
    where
        F: Future<Output = Result<(), SendError>>,
    {
        loop {
            self.work_released().await;
            let sent = send().await;
            if !matches!(sent, Err(SendError::Restarting)) {
                return sent;
            }
        }
    }

    pub(super) fn refuse_while_restarting(&self) -> Result<(), SendError> {
        if self.lifecycle.work_hold().is_held() {
            return Err(SendError::Restarting);
        }
        Ok(())
    }

    /// What a restart would stop: the working sessions, each by its automation run when it has one.
    pub fn working_sessions(&self) -> Result<HashSet<String>, SendError> {
        let mut busy = HashSet::new();
        if let Some(waits) = self.shared.credential_waits.get() {
            busy = waits.waiting_chats();
            let approvals = waits.chats_to_approve();
            // Nothing runs in a chat that asked for a key, but a task's parent still waits for it.
            busy.retain(|id| {
                approvals.contains(id) || self.get_chat(id).is_some_and(|chat| chat.is_delegated())
            });
        }
        let indexed = self.shared.deps.idle_queue_chat_ids()?;
        let active: Vec<_> = self
            .shared
            .active_chats
            .iter()
            .map(|entry| entry.key().clone())
            .collect();
        let queued = indexed.unwrap_or_else(|| active.iter().cloned().collect());
        for id in queued {
            if self.dispatchable_head(&id)?.is_some() {
                busy.insert(id);
            }
        }
        busy.extend(
            self.shared
                .active_queue_echoes
                .iter()
                .map(|entry| entry.key().clone()),
        );
        for id in active {
            if self.get_active(&id).is_some_and(|cell| {
                let active = cell.lock_recover();
                shared::is_working(&active.chat) || active.running_since_ms.is_some()
            }) || self.shared.permissions.lock_recover().has_pending(&id)
                || self.shared.orchestration.computer_waiting(&id).is_some()
                || shared::background_works(&self.shared.deps.tracker_list_live(&id))
            {
                busy.insert(id);
            }
        }
        busy.extend(self.lifecycle.chats_in_flight());
        let run_of = |id: &str| self.get_chat(id).and_then(|chat| chat.automation_run_id);
        Ok(busy
            .into_iter()
            .map(|id| run_of(&id).unwrap_or(id))
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::super::idle_compaction_tests::fixture;
    use super::super::idle_stop_tests::running_shell;
    use super::super::idle_test_session::IdleTestSession;
    use super::super::maintenance_queue_payload::tests::task;
    use super::super::maintenance_queue_quiescence::tests::{claude, sent};
    use crate::credential_waits::CredentialWaits;
    use mainframe_types::background_task::BackgroundTask;
    use mainframe_types::sync::LockExt as _;
    use std::collections::HashSet;
    use std::sync::Arc;
    use std::time::Duration;

    struct KeyFor(&'static str);

    impl CredentialWaits for KeyFor {
        fn waiting_chats(&self) -> HashSet<String> {
            HashSet::from([self.0.to_string()])
        }
        fn chats_to_approve(&self) -> HashSet<String> {
            HashSet::new()
        }
        fn env_keys_of(&self, _: &str) -> Vec<String> {
            Vec::new()
        }
        fn withdraw_env_keys(&self, _: &str, _: &[String]) {}
        fn withdraw_approvals(&self, _: &str) {}
        fn withdraw_chat(&self, _: &str) {}
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn restart_waits_for_a_queued_prompt_before_the_turn_starts() {
        let (manager, _, _) = fixture(IdleTestSession::new()).await;
        assert_eq!(manager.working_sessions().unwrap().len(), 0);
        manager
            .enqueue_maintenance_input("c", "next", None, None)
            .await
            .unwrap();
        assert_eq!(manager.working_sessions().unwrap().len(), 1);
        manager.shared.pause_maintenance_queue("c", "Stopped");
        assert_eq!(manager.working_sessions().unwrap().len(), 0);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_task_result_during_a_restart_that_is_called_off_still_arrives() {
        let (manager, _, session) = fixture(claude()).await;
        manager.hold_work(Duration::from_secs(30));
        let task = task();
        let sending = manager.enqueue_task_result("c", "text", "Review", &task);
        tokio::pin!(sending);
        tokio::select! {
            biased;
            sent = &mut sending => panic!("{sent:?}"),
            () = tokio::task::yield_now() => manager.release_work(),
        }
        sending.await.unwrap();
        manager.drain_scheduled_queue("c").await.unwrap();
        assert_eq!(sent(&session), ["text"]);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_server_left_running_is_no_working_session() {
        let (manager, deps, _) = fixture(IdleTestSession::new()).await;
        for (port, working) in [(Some(3000), 0), (None, 1)] {
            let task = BackgroundTask {
                port,
                ..running_shell()
            };
            *deps.emitter.live_tasks.lock_recover() = vec![task];
            assert_eq!(manager.working_sessions().unwrap().len(), working);
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn a_key_holds_a_restart_only_when_a_task_asked_for_it() {
        let (manager, _, _) = fixture(IdleTestSession::new()).await;
        manager.attach_credential_waits(Arc::new(KeyFor("c")));
        assert_eq!(manager.working_sessions().unwrap().len(), 0);
        {
            let cell = manager.shared.active("c").unwrap();
            let chat = &mut cell.lock_recover().chat;
            chat.parent_chat_id = Some(Some("parent".into()));
            chat.orchestration.created_by_chat_id = Some("parent".into());
        }
        assert_eq!(manager.working_sessions().unwrap().len(), 1);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn restart_counts_a_hidden_side_chat_and_an_automations_chat_as_its_run() {
        let (manager, _, _) = fixture(IdleTestSession::new()).await;
        {
            let cell = manager.shared.active("c").unwrap();
            let mut active = cell.lock_recover();
            active.chat.temporary = true;
            active.chat.parent_chat_id = Some(Some("parent".into()));
            active.running_since_ms = Some(1);
            active.chat.automation_run_id = Some("run".into());
        }
        let working = manager.working_sessions().unwrap();
        assert_eq!(working.into_iter().collect::<Vec<_>>(), ["run"]);
    }
}
