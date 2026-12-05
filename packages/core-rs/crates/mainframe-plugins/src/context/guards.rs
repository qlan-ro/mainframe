//! Stand-ins for capabilities a manifest did not declare.

use super::*;

fn cap_err(cap: &str) -> PluginError {
    PluginError::CapabilityRequired(cap.to_string())
}

pub struct GuardDb;
impl PluginDatabase for GuardDb {
    fn actor(&self) -> Result<&crate::db_context::PluginSqlite, PluginError> {
        Err(cap_err("storage"))
    }
    fn run_migration(&self, _sql: String) -> BoxFuture<'_, Result<(), PluginError>> {
        Box::pin(async { Err(cap_err("storage")) })
    }
    fn execute(&self, _sql: String, _p: Vec<SqlValue>) -> BoxFuture<'_, Result<(), PluginError>> {
        Box::pin(async { Err(cap_err("storage")) })
    }
    fn query_all(
        &self,
        _sql: String,
        _p: Vec<SqlValue>,
    ) -> BoxFuture<'_, Result<Vec<Row>, PluginError>> {
        Box::pin(async { Err(cap_err("storage")) })
    }
    fn query_one(
        &self,
        _sql: String,
        _p: Vec<SqlValue>,
    ) -> BoxFuture<'_, Result<Option<Row>, PluginError>> {
        Box::pin(async { Err(cap_err("storage")) })
    }
}

pub struct GuardAttachments;
impl PluginAttachments for GuardAttachments {
    fn save(
        &self,
        _e: &str,
        _f: AttachmentUpload,
    ) -> BoxFuture<'_, Result<PluginAttachmentMeta, PluginError>> {
        Box::pin(async { Err(cap_err("storage")) })
    }
    fn get(
        &self,
        _e: &str,
        _id: &str,
    ) -> BoxFuture<'_, Result<Option<AttachmentData>, PluginError>> {
        Box::pin(async { Err(cap_err("storage")) })
    }
    fn list(&self, _e: &str) -> BoxFuture<'_, Result<Vec<PluginAttachmentMeta>, PluginError>> {
        Box::pin(async { Err(cap_err("storage")) })
    }
    fn delete(&self, _e: &str, _id: &str) -> BoxFuture<'_, Result<(), PluginError>> {
        Box::pin(async { Err(cap_err("storage")) })
    }
}

/// UI without `ui:panels`/`ui:notifications`. The TS throwing Proxy has no
/// sync-fallible analogue here (these methods return no Result), so calls are
/// logged and dropped — the one deviation from the throwing guard, on an
/// untested misconfiguration path.
pub struct NoopUi;
impl PluginUi for NoopUi {
    fn add_panel(&self, _zone: UiZone, _label: &str, _icon: Option<&str>) -> String {
        tracing::error!("plugin ui used without 'ui:panels' or 'ui:notifications' capability");
        String::new()
    }
    fn remove_panel(&self, _id: Option<&str>) {}
    fn add_action(&self, _id: &str, _label: &str, _shortcut: &str, _icon: Option<&str>) {}
    fn remove_action(&self, _id: &str) {}
    fn notify(&self, _options: NotifyOptions) -> BoxFuture<'_, ()> {
        Box::pin(async {})
    }
}

pub use crate::github_port_guard::GuardGitHub;
