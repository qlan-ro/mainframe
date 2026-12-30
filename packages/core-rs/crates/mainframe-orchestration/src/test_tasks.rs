//! In-memory `TaskStore` for the tool tests.

use mainframe_types::sync::LockExt as _;
use std::collections::BTreeMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use mainframe_types::orchestration::{DelegatedTask, TaskRole};

use crate::errors::PortError;
use crate::ports::{BoxFuture, TaskStore};

type Hook = Arc<Mutex<Option<BoxFuture<'static, ()>>>>;

#[derive(Clone, Default)]
pub struct FakeTasks {
    pub rows: Arc<Mutex<Vec<DelegatedTask>>>,
    /// Reads fail while set, as on a locked or broken database.
    pub fail_reads: Arc<AtomicBool>,
    /// Writes fail while set.
    pub fail_writes: Arc<AtomicBool>,
    pub before_insert: Hook,
    /// Each task's recorded steer input, as the `delegated_tasks` column.
    pub steer_attempts: Arc<Mutex<BTreeMap<String, String>>>,
}

impl FakeTasks {
    pub fn all(&self) -> Vec<DelegatedTask> {
        self.rows.lock_recover().clone()
    }

    pub fn find(&self, id: &str) -> Option<DelegatedTask> {
        self.all().into_iter().find(|t| t.id == id)
    }

    pub fn mark_queued(&self, results: &[mainframe_types::orchestration::QueuedTaskResult]) {
        use mainframe_types::orchestration::TaskDelivery;
        for row in self.rows.lock_recover().iter_mut() {
            if row.delivery == TaskDelivery::Owed && results.iter().any(|r| r.task_id == row.id) {
                row.delivery = TaskDelivery::Queued;
            }
        }
    }

    pub fn deliver_queued_results(&self, parent: &str) {
        use mainframe_types::orchestration::TaskDelivery;
        for row in self.rows.lock_recover().iter_mut() {
            if row.parent_chat_id == parent && row.delivery == TaskDelivery::Queued {
                row.delivery = TaskDelivery::Delivered;
            }
        }
    }

    pub fn acknowledge(&self, task_id: &str) {
        use mainframe_types::orchestration::TaskDelivery;
        for row in self.rows.lock_recover().iter_mut() {
            if row.id == task_id && row.delivery == TaskDelivery::Queued {
                row.delivery = TaskDelivery::Acknowledged;
            }
        }
    }

    fn readable(&self) -> Result<(), PortError> {
        Self::check(&self.fail_reads)
    }

    fn writable(&self) -> Result<(), PortError> {
        Self::check(&self.fail_writes)
    }

    fn check(broken: &AtomicBool) -> Result<(), PortError> {
        if broken.load(Ordering::SeqCst) {
            return Err(PortError::Internal("database is locked".into()));
        }
        Ok(())
    }

    fn select(&self, f: impl Fn(&DelegatedTask) -> bool) -> Vec<DelegatedTask> {
        self.all().into_iter().filter(|t| f(t)).collect()
    }
}

async fn run_once(hook: &Hook) {
    let pending = hook.lock_recover().take();
    if let Some(pending) = pending {
        pending.await;
    }
}

impl TaskStore for FakeTasks {
    fn insert(&self, task: DelegatedTask) -> BoxFuture<'_, Result<(), PortError>> {
        Box::pin(async move {
            run_once(&self.before_insert).await;
            self.writable()?;
            self.rows.lock_recover().push(task);
            Ok(())
        })
    }

    fn update(&self, task: DelegatedTask) -> BoxFuture<'_, Result<(), PortError>> {
        Box::pin(async move {
            self.writable()?;
            if task.delivery != mainframe_types::orchestration::TaskDelivery::Owed {
                self.steer_attempts.lock_recover().remove(&task.id);
            }
            let mut rows = self.rows.lock_recover();
            if let Some(row) = rows.iter_mut().find(|t| t.id == task.id) {
                *row = task;
            }
            Ok(())
        })
    }

    fn get<'a>(
        &'a self,
        task_id: &'a str,
    ) -> BoxFuture<'a, Result<Option<DelegatedTask>, PortError>> {
        Box::pin(async move {
            self.readable()?;
            Ok(self.find(task_id))
        })
    }

    fn by_child<'a>(
        &'a self,
        child: &'a str,
    ) -> BoxFuture<'a, Result<Option<DelegatedTask>, PortError>> {
        Box::pin(async move {
            self.readable()?;
            Ok(self
                .select(|t| t.child_chat_id == child && t.role != TaskRole::Session)
                .into_iter()
                .next())
        })
    }

    fn by_request<'a>(
        &'a self,
        parent: &'a str,
        key: &'a str,
    ) -> BoxFuture<'a, Result<Option<DelegatedTask>, PortError>> {
        Box::pin(async move {
            self.readable()?;
            Ok(self
                .select(|t| {
                    t.parent_chat_id == parent && t.client_request_id.as_deref() == Some(key)
                })
                .into_iter()
                .next())
        })
    }

    fn by_parent<'a>(
        &'a self,
        parent: &'a str,
        limit: u32,
    ) -> BoxFuture<'a, Result<Vec<DelegatedTask>, PortError>> {
        Box::pin(async move {
            self.readable()?;
            let mut rows =
                self.select(|t| t.parent_chat_id == parent && t.role != TaskRole::Session);
            rows.reverse();
            rows.truncate(limit as usize);
            Ok(rows)
        })
    }

    fn nonterminal(&self) -> BoxFuture<'_, Result<Vec<DelegatedTask>, PortError>> {
        Box::pin(async move {
            self.readable()?;
            Ok(self.select(|t| !t.status.is_terminal() && t.role != TaskRole::Session))
        })
    }

    fn awaited<'a>(
        &'a self,
        parent: &'a str,
    ) -> BoxFuture<'a, Result<Vec<DelegatedTask>, PortError>> {
        Box::pin(async move {
            use mainframe_types::orchestration::TaskDelivery;
            self.readable()?;
            let settled = |t: &DelegatedTask| {
                t.status.is_terminal()
                    && !matches!(t.delivery, TaskDelivery::Owed | TaskDelivery::Queued)
            };
            Ok(self.select(|t| t.parent_chat_id == parent && !settled(t)))
        })
    }

    fn owed(&self) -> BoxFuture<'_, Result<Vec<DelegatedTask>, PortError>> {
        Box::pin(async move {
            use mainframe_types::orchestration::TaskDelivery;
            Ok(self.select(|t| t.delivery == TaskDelivery::Owed))
        })
    }

    fn interrupt_unfinished(&self) -> BoxFuture<'_, Result<usize, PortError>> {
        Box::pin(async move {
            use mainframe_types::orchestration::{TaskDelivery, TaskStatus};
            let mut rows = self.rows.lock_recover();
            let mut n = 0;
            for row in rows.iter_mut().filter(|t| !t.status.is_terminal()) {
                row.status = TaskStatus::Interrupted;
                row.delivery = match row.role {
                    TaskRole::Session => TaskDelivery::Owed,
                    _ => TaskDelivery::Dropped,
                };
                n += 1;
            }
            Ok(n)
        })
    }

    fn set_steer_attempt<'a>(
        &'a self,
        task_ids: &'a [String],
        input_id: Option<&'a str>,
    ) -> BoxFuture<'a, Result<(), PortError>> {
        Box::pin(async move {
            self.writable()?;
            let mut attempts = self.steer_attempts.lock_recover();
            for task_id in task_ids {
                match input_id {
                    Some(input_id) => attempts.insert(task_id.clone(), input_id.to_owned()),
                    None => attempts.remove(task_id),
                };
            }
            Ok(())
        })
    }

    fn owed_steer_attempts(&self) -> BoxFuture<'_, Result<Vec<(String, String)>, PortError>> {
        Box::pin(async move {
            self.readable()?;
            let owed: Vec<String> = self.owed().await?.into_iter().map(|t| t.id).collect();
            Ok(self
                .steer_attempts
                .lock_recover()
                .iter()
                .filter(|(task_id, _)| owed.contains(task_id))
                .map(|(task_id, input_id)| (task_id.clone(), input_id.clone()))
                .collect())
        })
    }
}
