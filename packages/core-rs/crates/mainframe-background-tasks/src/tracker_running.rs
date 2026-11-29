use super::*;

impl BackgroundTaskTracker {
    pub(super) fn index_bash(&self, chat_id: &str, task: &BackgroundTask) {
        if task.kind == BackgroundWorkKind::Bash && task.status == BackgroundTaskStatus::Running {
            self.running_bash
                .entry(chat_id.to_string())
                .or_default()
                .insert(task.id.clone());
        } else if let dashmap::mapref::entry::Entry::Occupied(mut entry) =
            self.running_bash.entry(chat_id.to_string())
        {
            entry.get_mut().remove(&task.id);
            if entry.get().is_empty() {
                entry.remove();
            }
        }
    }

    pub(crate) fn has_running_bash(&self) -> bool {
        !self.running_bash.is_empty()
    }

    pub(crate) fn running_bash(&self) -> Vec<(String, BackgroundTask)> {
        let mut keys = Vec::new();
        for chat in &self.running_bash {
            keys.extend(
                chat.value()
                    .iter()
                    .map(|id| (chat.key().clone(), id.clone())),
            );
        }
        keys.into_iter()
            .filter_map(|(chat, id)| {
                let task = self.get(&chat, &id)?;
                (task.kind == BackgroundWorkKind::Bash
                    && task.status == BackgroundTaskStatus::Running)
                    .then_some((chat, task))
            })
            .collect()
    }

    pub(crate) fn is_recovered_output(&self, path: &str) -> bool {
        self.by_chat.iter().any(|chat| {
            chat.value().values().any(|task| {
                task.recovered == Some(true) && task.output_path.as_deref() == Some(path)
            })
        })
    }

    pub fn remove_chat(&self, chat_id: &str) {
        if let dashmap::mapref::entry::Entry::Occupied(entry) =
            self.by_chat.entry(chat_id.to_string())
        {
            self.running_bash.remove(chat_id);
            self.writers.retain(|(chat, _), _| chat != chat_id);
            entry.remove();
        }
    }
}
