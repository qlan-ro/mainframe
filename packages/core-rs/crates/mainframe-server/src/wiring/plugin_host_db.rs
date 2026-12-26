//! The daemon-side `PluginHostDb`: chat creation through the `Db` actor and
//! settings through `Db`'s `SettingsKv`.

use std::sync::Arc;

use crate::db::Db;
use crate::default_adapter::default_adapter;
use mainframe_adapter_api::AdapterRegistry;
use mainframe_plugins::{BoxFuture, PluginError, PluginHostDb};
use mainframe_types::chat::{Chat, NewChat};
use mainframe_types::chat_patch::ChatPatch;
use mainframe_types::settings_kv::SettingsKv;

pub struct DaemonPluginHostDb {
    db: Db,
    adapters: Arc<AdapterRegistry>,
}

impl DaemonPluginHostDb {
    pub fn new(db: Db, adapters: Arc<AdapterRegistry>) -> Self {
        Self { db, adapters }
    }
}

impl PluginHostDb for DaemonPluginHostDb {
    fn database_path(&self, _: &std::path::Path) -> Result<std::path::PathBuf, PluginError> {
        Ok(self.db.call_blocking(|db| db.file_path())?)
    }
    fn default_adapter(&self) -> BoxFuture<'_, Result<String, PluginError>> {
        Box::pin(async move { Ok(default_adapter(&self.db, &self.adapters).await?) })
    }

    fn create_chat(
        &self,
        new_chat: NewChat,
        plan_mode: bool,
    ) -> BoxFuture<'_, Result<(Chat, bool), PluginError>> {
        Box::pin(async move {
            self.db
                .call(move |db| {
                    let request = new_chat.request_id.as_deref();
                    if let Some(id) = request
                        && let Some(made) = db.chats.requested(id)?
                    {
                        return Ok((made, false));
                    }
                    let mut chat = db.chats.create(&new_chat)?;
                    if plan_mode {
                        let patch = ChatPatch {
                            plan_mode: Some(true),
                            ..Default::default()
                        };
                        db.chats.update(&chat.id, &patch)?;
                        chat.plan_mode = Some(true);
                    }
                    Ok((chat, true))
                })
                .await
                .map_err(Into::into)
        })
    }

    fn settings(&self) -> &dyn SettingsKv {
        &self.db
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn memory() -> Db {
        Db::spawn(|| mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:"))).unwrap()
    }

    #[tokio::test]
    async fn a_chat_takes_the_default_provider_and_plan_mode_and_is_made_once_per_request() {
        let db = memory();
        let host = DaemonPluginHostDb::new(db.clone(), Arc::new(AdapterRegistry::new()));
        assert_eq!(host.default_adapter().await.unwrap(), "claude");

        let project = db
            .call(|db| {
                db.settings.set("general", "defaultAdapterId", "codex")?;
                db.projects.create("/tmp/p1", None)
            })
            .await
            .unwrap();
        let new_chat = NewChat {
            project_id: project.id,
            adapter_id: host.default_adapter().await.unwrap(),
            request_id: Some("start-1".into()),
            ..Default::default()
        };
        let (chat, created) = host.create_chat(new_chat.clone(), true).await.unwrap();
        assert!(created);
        let (repeated, created) = host.create_chat(new_chat, true).await.unwrap();
        assert_eq!((repeated.id, created), (chat.id.clone(), false));
        assert_eq!(chat.plan_mode, Some(true));
        let stored = db.call(move |db| db.chats.get(&chat.id)).await.unwrap();
        let stored = stored.unwrap();
        let expected = ("codex".to_string(), Some(true));
        assert_eq!((stored.adapter_id, stored.plan_mode), expected);
    }

    #[tokio::test]
    async fn a_chat_that_cannot_be_stored_is_reported() {
        let db = memory();
        db.call(|db| {
            db.connection().execute_batch("DROP TABLE chats")?;
            Ok(())
        })
        .await
        .unwrap();
        let host = DaemonPluginHostDb::new(db, Arc::new(AdapterRegistry::new()));
        let new_chat = NewChat {
            project_id: "p".into(),
            adapter_id: "claude".into(),
            ..Default::default()
        };
        assert!(host.create_chat(new_chat, false).await.is_err());
    }
}
