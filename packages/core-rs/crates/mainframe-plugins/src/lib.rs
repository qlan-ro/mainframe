//! The builtin plugin registry, the capability contexts (db / attachments / ui
//! / events / config), the manifest validator, the chat/project service
//! surfaces, and the builtin `todos` plugin.
//!
//! Plugins are **builtin-only**: `claude` and `codex` are their own native
//! crates; `todos` lives here. There is no dynamic third-party plugin loading
//! and no JS runtime — the manifest/capability model is kept so a WASM loader
//! can add loading later, and the `manager` registers plugins through
//! `load_builtin` only.
#![forbid(unsafe_code)]
#![cfg_attr(
    test,
    allow(
        clippy::too_many_lines,
        clippy::unwrap_used,
        clippy::expect_used,
        reason = "Test assertions and scenarios"
    )
)]

pub mod attachment_context;
pub mod context;
pub mod db_context;
pub mod github_port;
mod github_port_guard;
pub mod manager;
pub mod project_docs;
pub mod project_storage;
pub mod services;
pub mod todos;
pub mod todos_github;
pub mod ui_context;

#[cfg(test)]
mod github_port_tests;

pub use context::{
    AttachmentData, AttachmentUpload, ChatService, CreateChatArgs, CreateChatResult, EmitSink,
    NotifyOptions, PluginAttachments, PluginContext, PluginContextDeps, PluginDatabase,
    PluginHostDb, PluginUi, build_plugin_context,
};
pub use db_context::PluginDatabaseContext;
pub use github_port::{
    CreateIssue, GitHubIssues, GitHubPortError, IssueFieldTimes, IssuePatch, IssueSnapshot,
    IssueState, RepoRef,
};
pub use mainframe_adapter_api::BoxFuture;
pub use manager::PluginManager;

/// Fallible-operation error for the plugin layer. Plugin routes answer every
/// one of these with an opaque 500, so no text here is wire contract.
#[derive(Debug, thiserror::Error)]
pub enum PluginError {
    #[error(transparent)]
    Sqlite(#[from] rusqlite::Error),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    /// The worker thread that owns a plugin's `data.db` could not take or
    /// answer the request.
    #[error("plugin database worker {0}")]
    Worker(&'static str),
    /// A store failure that is not one of the flattened variants above (a
    /// dead worker, a broken invariant).
    #[error(transparent)]
    Db(mainframe_db::DbError),
    /// Returned when a gated subsystem is used without its manifest
    /// capability.
    #[error("Plugin capability '{0}' is required but not declared in manifest")]
    CapabilityRequired(String),
    /// An attachment entity id that is not a single safe path segment.
    #[error("Invalid entityId path segment: {0:?}")]
    InvalidEntityId(String),
    /// A row the plugin just wrote could not be read back.
    #[error("{0}")]
    Invariant(&'static str),
}

impl From<mainframe_db::DbError> for PluginError {
    fn from(error: mainframe_db::DbError) -> Self {
        match error {
            mainframe_db::DbError::Sqlite(error) => Self::Sqlite(error),
            mainframe_db::DbError::Json(error) => Self::Json(error),
            mainframe_db::DbError::Io(error) => Self::Io(error),
            other => Self::Db(other),
        }
    }
}
