//! The provider a new chat runs on when its creator names none.

use mainframe_adapter_api::AdapterRegistry;
use mainframe_db::DbError;

use crate::db::Db;

const FALLBACK_ADAPTER: &str = "claude";

/// The configured default, then the first installed one, as the desktop app
/// chooses.
pub(crate) async fn default_adapter(
    db: &Db,
    registry: &AdapterRegistry,
) -> Result<String, DbError> {
    let configured = db
        .call(|db| db.settings.get("general", "defaultAdapterId"))
        .await?;
    Ok(configured
        .or_else(|| registry.first_installed())
        .unwrap_or_else(|| FALLBACK_ADAPTER.to_owned()))
}
