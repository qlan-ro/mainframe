use super::{BackgroundTaskTracker, ProcessIdentity};

type WriterObservation = (u32, Option<ProcessIdentity>);
pub(super) type Writers = dashmap::DashMap<(String, String), WriterObservation>;

impl BackgroundTaskTracker {
    pub(crate) async fn track_writer(&self, chat_id: &str, task_id: &str, pid: u32) {
        let Some(observed_task) = self.get(chat_id, task_id) else {
            return;
        };
        let identity = self
            .process
            .inspect(pid)
            .await
            .ok()
            .flatten()
            .map(|info| info.identity)
            .filter(ProcessIdentity::is_precise);
        let Some(chat) = self.by_chat.get(chat_id) else {
            return;
        };
        if chat.get(task_id).is_some_and(|task| {
            task.started_at == observed_task.started_at
                && task.status == observed_task.status
                && task.output_path == observed_task.output_path
        }) {
            self.record_writer(chat_id, task_id, pid, identity);
        }
    }

    fn record_writer(
        &self,
        chat_id: &str,
        task_id: &str,
        pid: u32,
        identity: Option<ProcessIdentity>,
    ) {
        let key = (chat_id.to_owned(), task_id.to_owned());
        let mut writer = self.writers.entry(key).or_insert((pid, None));
        if writer.0 != pid || writer.1.is_none() {
            *writer = (pid, identity);
        }
    }

    pub(crate) fn writer_identity(&self, chat_id: &str, task_id: &str) -> Option<ProcessIdentity> {
        self.writers
            .get(&(chat_id.to_owned(), task_id.to_owned()))?
            .1
            .clone()
    }

    #[cfg(test)]
    pub(crate) fn set_pid(&self, chat_id: &str, task_id: &str, pid: u32) {
        self.record_writer(chat_id, task_id, pid, None);
    }

    #[cfg(test)]
    pub(crate) fn get_pid(&self, chat_id: &str, task_id: &str) -> Option<u32> {
        self.writers
            .get(&(chat_id.to_owned(), task_id.to_owned()))
            .map(|writer| writer.0)
    }
}
