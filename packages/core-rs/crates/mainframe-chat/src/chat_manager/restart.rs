use super::*;
use mainframe_types::sync::LockExt as _;

impl ChatManager {
    pub fn restart_work_count(&self) -> Result<usize, SendError> {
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
        Ok(busy.len())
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
        assert_eq!(manager.restart_work_count().unwrap(), 0);
        manager
            .enqueue_maintenance_input("c", "next", None, None)
            .await
            .unwrap();
        assert_eq!(manager.restart_work_count().unwrap(), 1);
        manager.shared.pause_maintenance_queue("c", "Stopped");
        assert_eq!(manager.restart_work_count().unwrap(), 0);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn restart_counts_an_active_side_chat_even_without_a_sidebar_entry() {
        let (manager, _, _) = fixture(IdleTestSession::new()).await;
        {
            let cell = manager.shared.active("c").unwrap();
            let mut active = cell.lock_recover();
            active.chat.temporary = true;
            active.chat.parent_chat_id = Some(Some("parent".into()));
            active.running_since_ms = Some(1);
        }
        assert_eq!(manager.restart_work_count().unwrap(), 1);
    }
}
