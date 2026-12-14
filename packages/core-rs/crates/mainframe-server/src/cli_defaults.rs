//! Reads what a provider's own CLI is configured for in a directory.

use std::sync::Arc;

use mainframe_adapter_api::{Adapter, AdapterRegistry};
use mainframe_types::chat::Chat;
use mainframe_types::model_choice::CliDefaults;
use mainframe_types::settings_kv::SettingsKv as _;

use crate::db::Db;

/// Where a chat runs, as far as its CLI configuration is concerned.
pub(crate) struct Place<'a> {
    pub project_id: Option<&'a str>,
    /// Overrides the project: the chat's worktree or scratch directory.
    pub directory: Option<&'a str>,
}

impl<'a> Place<'a> {
    pub(crate) fn of(chat: &'a Chat) -> Self {
        Self {
            project_id: Some(&chat.project_id),
            directory: chat
                .worktree_path
                .as_deref()
                .or(chat.scratch_path.as_deref()),
        }
    }

    /// The home directory stands in for a place without a project.
    async fn path(&self, db: &Db) -> Option<String> {
        if let Some(directory) = self.directory {
            return Some(directory.to_string());
        }
        let project = match self.project_id.map(str::to_string) {
            Some(id) => match db.call(move |d| d.projects.get(&id)).await {
                Ok(project) => project,
                Err(error) => {
                    tracing::warn!(%error, "project read failed");
                    return None;
                }
            },
            None => None,
        };
        project
            .map(|p| p.path)
            .or_else(|| dirs::home_dir().map(|p| p.to_string_lossy().into_owned()))
    }
}

/// An adapter with the directory and executable its CLI runs with.
struct Cli {
    adapter: Arc<dyn Adapter>,
    cwd: String,
    executable: Option<String>,
}

async fn locate(
    db: &Db,
    adapters: &AdapterRegistry,
    adapter_id: &str,
    place: Place<'_>,
) -> Option<Cli> {
    let adapter = adapters.get(adapter_id)?;
    let cwd = place.path(db).await?;
    let key = format!("{adapter_id}.executablePath");
    let executable = db
        .get("provider", &key)
        .await
        .inspect_err(|error| tracing::warn!(%error, "provider executable read failed"))
        .ok()?
        .filter(|value| !value.is_empty());
    Some(Cli {
        adapter,
        cwd,
        executable,
    })
}

/// The model the CLI itself runs in `place`; `None` when it could not be read.
pub(crate) async fn read_model(
    db: &Db,
    adapters: &AdapterRegistry,
    adapter_id: &str,
    place: Place<'_>,
) -> Option<String> {
    let cli = locate(db, adapters, adapter_id, place).await?;
    cli.adapter.configured_model(cli.cwd, cli.executable).await
}

/// `None`, logged, when the configuration could not be read.
pub(crate) async fn read(
    db: &Db,
    adapters: &AdapterRegistry,
    adapter_id: &str,
    place: Place<'_>,
) -> Option<CliDefaults> {
    let cli = locate(db, adapters, adapter_id, place).await?;
    cli.adapter
        .cli_defaults(cli.cwd, cli.executable)
        .await
        .inspect_err(
            |error| tracing::warn!(%error, adapter_id, "CLI configuration could not be read"),
        )
        .ok()
}
