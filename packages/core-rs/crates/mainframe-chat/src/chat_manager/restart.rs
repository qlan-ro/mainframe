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

    pub(super) fn refuse_while_restarting(&self) -> Result<(), SendError> {
        if self.lifecycle.work_hold().is_held() {
            return Err(SendError::Restarting);
        }
        Ok(())
    }

    /// What a restart would stop: the working sessions, each by its automation run when it has one.
    pub fn working_sessions(&self) -> Result<HashSet<String>, SendError> {
        let mut busy = self.shared.credential_chats();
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
                || !self.shared.deps.tracker_list_live(&id).is_empty()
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
    use super::super::idle_test_session::IdleTestSession;
    use mainframe_types::sync::LockExt as _;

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
