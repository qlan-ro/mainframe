use std::path::{Path, PathBuf};

use mainframe_db::VendorStore;
use mainframe_types::seam_error::SeamError;

use crate::db::Db;

pub(crate) fn path_for_store(
    data_dir: &Path,
    store: VendorStore,
) -> Result<Option<PathBuf>, SeamError> {
    (store == VendorStore::Mainframe)
        .then(|| std::path::absolute(data_dir.join("codex-home")))
        .transpose()
        .map_err(SeamError::new)
}

async fn store_for_chat(db: &Db, chat_id: &str) -> Result<VendorStore, SeamError> {
    let chat_id = chat_id.to_owned();
    db.call(move |db| db.chats.vendor_store(&chat_id))
        .await
        .map_err(SeamError::new)
}

pub(crate) async fn home_for_chat(
    db: &Db,
    data_dir: &Path,
    adapter_id: &str,
    chat_id: &str,
) -> Result<Option<PathBuf>, SeamError> {
    if adapter_id != "codex" {
        return Ok(None);
    }
    path_for_store(data_dir, store_for_chat(db, chat_id).await?)
}

pub(crate) async fn prepare_spawn(
    db: &Db,
    data_dir: &Path,
    owner: Option<&Path>,
    chat_id: &str,
) -> Result<(), SeamError> {
    let store = store_for_chat(db, chat_id).await?;
    if store == VendorStore::Owner {
        return Ok(());
    }

    let owner = owner
        .map(Path::to_owned)
        .ok_or_else(|| SeamError::msg("Cannot locate the owner Codex home"))?;
    let data_dir = data_dir.to_owned();
    let isolated = tokio::task::spawn_blocking(move || {
        mainframe_adapter_codex::home::provision_home(&owner, &data_dir)
    })
    .await
    .map_err(SeamError::new)?
    .map_err(SeamError::new)?;
    if store == VendorStore::Mainframe {
        return if isolated {
            Ok(())
        } else {
            Err(SeamError::msg(
                "This chat's Codex home requires file-based Codex credentials",
            ))
        };
    }

    let store = if isolated {
        VendorStore::Mainframe
    } else {
        tracing::warn!(
            chat_id,
            "Codex uses a non-file credential store, using the owner home"
        );
        VendorStore::Owner
    };
    let chat_id = chat_id.to_owned();
    db.call(move |db| db.chats.select_vendor_store(&chat_id, store))
        .await
        .map_err(SeamError::new)
}

#[cfg(test)]
#[path = "codex_home_tests.rs"]
mod tests;
