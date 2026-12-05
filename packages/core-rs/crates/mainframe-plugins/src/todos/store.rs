//! The project-scoped todo storage interface and its SQLite implementation.
//!
//! Every todo route reads and writes through a `TodoStore` that the project
//! storage selection (`crate::project_storage`) hands it. The SQLite store
//! wraps today's `repo` queries and the plugin's attachment capability
//! unchanged, so the HTTP contract (status codes, shapes, ordering) stays the
//! same. GitHub touch stamps, notifications and chat creation are side effects
//! of the routes and stay there.

#[path = "repo.rs"]
mod repo;

use std::sync::Arc;

use mainframe_adapter_api::BoxFuture;
use mainframe_types::plugin::PluginAttachmentMeta;

use super::input::{CreateTodo, PatchTodo};
use super::types::{Todo, TodoStatus};
use crate::PluginError;
use crate::context::{AttachmentData, AttachmentUpload, PluginAttachments, PluginDatabase};

type StoreResult<'a, T> = BoxFuture<'a, Result<T, PluginError>>;

/// A backend that owns the todos of the projects selected to it.
///
/// Project scope: `list` and `create` name their project, and `dependencies`
/// resolves numbers inside the todo's own project. Ids are unique across
/// projects, so the id-keyed operations need no project argument.
pub(crate) trait TodoStore: Send + Sync {
    /// The project's todos ordered by status, then `order_index`, then
    /// creation time.
    fn list<'a>(&'a self, project_id: &'a str) -> StoreResult<'a, Vec<Todo>>;
    fn get<'a>(&'a self, id: &'a str) -> StoreResult<'a, Option<Todo>>;
    /// Inserts a todo numbered one past the project's highest number.
    fn create<'a>(&'a self, id: &'a str, input: CreateTodo, now: &'a str) -> StoreResult<'a, ()>;
    /// Applies the patch's present fields and stamps `updated_at`.
    fn patch<'a>(&'a self, id: &'a str, patch: &'a PatchTodo, now: &'a str) -> StoreResult<'a, ()>;
    fn move_to<'a>(
        &'a self,
        id: &'a str,
        status: &'a TodoStatus,
        now: &'a str,
    ) -> StoreResult<'a, ()>;
    /// Removes the todo and any GitHub pair mapping it owns. Deleting a missing
    /// id succeeds.
    fn delete<'a>(&'a self, id: &'a str) -> StoreResult<'a, ()>;
    /// The todo's dependencies, resolved by number within its project; missing
    /// numbers are skipped.
    fn dependencies<'a>(&'a self, todo: &'a Todo) -> StoreResult<'a, Vec<Todo>>;
    fn list_attachments<'a>(
        &'a self,
        todo_id: &'a str,
    ) -> StoreResult<'a, Vec<PluginAttachmentMeta>>;
    fn save_attachment<'a>(
        &'a self,
        todo_id: &'a str,
        upload: AttachmentUpload,
    ) -> StoreResult<'a, PluginAttachmentMeta>;
    fn get_attachment<'a>(
        &'a self,
        todo_id: &'a str,
        attachment_id: &'a str,
    ) -> StoreResult<'a, Option<AttachmentData>>;
    fn delete_attachment<'a>(
        &'a self,
        todo_id: &'a str,
        attachment_id: &'a str,
    ) -> StoreResult<'a, ()>;
}

/// Todos in the plugin's `data.db`, attachments in its attachment directory.
pub(crate) struct SqliteTodoStore {
    db: Arc<dyn PluginDatabase>,
    attachments: Arc<dyn PluginAttachments>,
}

impl SqliteTodoStore {
    pub(crate) fn new(
        db: Arc<dyn PluginDatabase>,
        attachments: Arc<dyn PluginAttachments>,
    ) -> Self {
        Self { db, attachments }
    }
}

impl TodoStore for SqliteTodoStore {
    fn list<'a>(&'a self, project_id: &'a str) -> StoreResult<'a, Vec<Todo>> {
        Box::pin(repo::list(self.db.as_ref(), project_id))
    }

    fn get<'a>(&'a self, id: &'a str) -> StoreResult<'a, Option<Todo>> {
        Box::pin(repo::fetch(self.db.as_ref(), id))
    }

    fn create<'a>(&'a self, id: &'a str, input: CreateTodo, now: &'a str) -> StoreResult<'a, ()> {
        Box::pin(repo::insert(self.db.as_ref(), id, input, now))
    }

    fn patch<'a>(&'a self, id: &'a str, patch: &'a PatchTodo, now: &'a str) -> StoreResult<'a, ()> {
        Box::pin(repo::update(self.db.as_ref(), id, patch, now))
    }

    fn move_to<'a>(
        &'a self,
        id: &'a str,
        status: &'a TodoStatus,
        now: &'a str,
    ) -> StoreResult<'a, ()> {
        Box::pin(repo::set_status(self.db.as_ref(), id, status, now))
    }

    fn delete<'a>(&'a self, id: &'a str) -> StoreResult<'a, ()> {
        Box::pin(repo::delete(self.db.as_ref(), id))
    }

    fn dependencies<'a>(&'a self, todo: &'a Todo) -> StoreResult<'a, Vec<Todo>> {
        Box::pin(repo::dependencies(self.db.as_ref(), todo))
    }

    fn list_attachments<'a>(
        &'a self,
        todo_id: &'a str,
    ) -> StoreResult<'a, Vec<PluginAttachmentMeta>> {
        self.attachments.list(todo_id)
    }

    fn save_attachment<'a>(
        &'a self,
        todo_id: &'a str,
        upload: AttachmentUpload,
    ) -> StoreResult<'a, PluginAttachmentMeta> {
        self.attachments.save(todo_id, upload)
    }

    fn get_attachment<'a>(
        &'a self,
        todo_id: &'a str,
        attachment_id: &'a str,
    ) -> StoreResult<'a, Option<AttachmentData>> {
        self.attachments.get(todo_id, attachment_id)
    }

    fn delete_attachment<'a>(
        &'a self,
        todo_id: &'a str,
        attachment_id: &'a str,
    ) -> StoreResult<'a, ()> {
        self.attachments.delete(todo_id, attachment_id)
    }
}
