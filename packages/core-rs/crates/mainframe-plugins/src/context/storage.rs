//! The `storage` capability's surfaces: the plugin's SQLite database, its
//! attachment directory, and the project storage selection built over them.

use std::sync::Arc;

use super::{PluginContextDeps, PluginDatabase, guards};
use crate::PluginError;
use crate::attachment_context::FsAttachmentContext;
use crate::context::PluginAttachments;
use crate::db_context::PluginDatabaseContext;
use crate::project_storage::ProjectStorage;
use crate::todos::store::SqliteTodoStore;

pub(super) struct Storage {
    pub db: Arc<dyn PluginDatabase>,
    pub attachments: Arc<dyn PluginAttachments>,
    pub projects: Arc<ProjectStorage>,
}

/// The real surfaces when `declared`, otherwise guards that reject every call
/// with `CapabilityRequired("storage")`. Projects default to local storage:
/// todos in this plugin's database, documents in the daemon's shared
/// `deps.project_documents`.
pub(super) fn build(deps: &PluginContextDeps, declared: bool) -> Result<Storage, PluginError> {
    let (db, attachments): (Arc<dyn PluginDatabase>, Arc<dyn PluginAttachments>) = if declared {
        (
            Arc::new(PluginDatabaseContext::open(
                &deps.plugin_dir.join("data.db"),
            )?),
            Arc::new(FsAttachmentContext::new(
                deps.plugin_dir.join("attachments"),
            )),
        )
    } else {
        (
            Arc::new(guards::GuardDb),
            Arc::new(guards::GuardAttachments),
        )
    };
    let todos = SqliteTodoStore::new(Arc::clone(&db), Arc::clone(&attachments));
    let documents = declared.then(|| Arc::clone(&deps.project_documents));
    let projects = Arc::new(ProjectStorage::local(Arc::new(todos), documents));
    Ok(Storage {
        db,
        attachments,
        projects,
    })
}
