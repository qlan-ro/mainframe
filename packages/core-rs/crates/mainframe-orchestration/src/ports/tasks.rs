//! The store of delegated tasks.

use mainframe_types::BoxFuture;
use mainframe_types::orchestration::DelegatedTask;

use crate::errors::PortError;

/// Persistence for `delegated_tasks`. Only `awaited` and the reads by id or
/// delivery see started chats' reports (`reports.rs`). Every failure is internal: the tools
/// never expose storage errors to the model. A failed read is an error, never
/// "nothing there": read as empty it would finish a task that still has open
/// subtasks, lift the task limits, or start a retried task twice.
pub trait TaskStore: Send + Sync {
    fn insert(&self, task: DelegatedTask) -> BoxFuture<'_, Result<(), PortError>>;
    fn update(&self, task: DelegatedTask) -> BoxFuture<'_, Result<(), PortError>>;
    fn get<'a>(
        &'a self,
        task_id: &'a str,
    ) -> BoxFuture<'a, Result<Option<DelegatedTask>, PortError>>;
    fn by_child<'a>(
        &'a self,
        child_chat_id: &'a str,
    ) -> BoxFuture<'a, Result<Option<DelegatedTask>, PortError>>;
    fn by_request<'a>(
        &'a self,
        parent_chat_id: &'a str,
        client_request_id: &'a str,
    ) -> BoxFuture<'a, Result<Option<DelegatedTask>, PortError>>;
    /// The parent's tasks, newest first.
    fn by_parent<'a>(
        &'a self,
        parent_chat_id: &'a str,
        limit: u32,
    ) -> BoxFuture<'a, Result<Vec<DelegatedTask>, PortError>>;
    fn nonterminal(&self) -> BoxFuture<'_, Result<Vec<DelegatedTask>, PortError>>;
    /// The tasks and started chats' reports the parent still waits for, oldest
    /// first: unfinished, or finished and not yet with it.
    fn awaited<'a>(
        &'a self,
        parent_chat_id: &'a str,
    ) -> BoxFuture<'a, Result<Vec<DelegatedTask>, PortError>>;
    fn owed(&self) -> BoxFuture<'_, Result<Vec<DelegatedTask>, PortError>>;
    /// Boot: marks every unfinished task interrupted (its CLI died with the
    /// previous daemon), and a started chat's report owed. Returns how many.
    fn interrupt_unfinished(&self) -> BoxFuture<'_, Result<usize, PortError>>;
    /// Records (or with `None` clears) the provider input a steer of these
    /// tasks' results went out as, before the steer is sent. Writing a
    /// delivery other than owed clears it too.
    fn set_steer_attempt<'a>(
        &'a self,
        task_ids: &'a [String],
        input_id: Option<&'a str>,
    ) -> BoxFuture<'a, Result<(), PortError>>;
    /// Every owed task's recorded steer input, as `(task_id, input_id)`.
    fn owed_steer_attempts(&self) -> BoxFuture<'_, Result<Vec<(String, String)>, PortError>>;
}
