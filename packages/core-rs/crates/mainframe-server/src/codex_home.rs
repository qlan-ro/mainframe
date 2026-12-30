use std::path::{Path, PathBuf};

use mainframe_db::VendorStore;
use mainframe_types::seam_error::SeamError;

use crate::db::Db;

fn mainframe_home(data_dir: &Path) -> Result<PathBuf, SeamError> {
    std::path::absolute(data_dir.join("codex-home")).map_err(SeamError::new)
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
    if adapter_id != "codex" || store_for_chat(db, chat_id).await? != VendorStore::Mainframe {
        return Ok(None);
    }
    mainframe_home(data_dir).map(Some)
}

fn missing_owner() -> SeamError {
    SeamError::msg("Cannot locate the owner Codex home")
}

/// Links the Mainframe home to `owner` and returns it, or fails before any app-server uses it.
pub(crate) fn linked_home(data_dir: &Path, owner: Option<&Path>) -> Result<PathBuf, SeamError> {
    let owner = owner.ok_or_else(missing_owner)?;
    let isolated =
        mainframe_adapter_codex::home::provision_home(owner, data_dir).map_err(SeamError::new)?;
    if !isolated {
        return Err(SeamError::msg(
            "This session can’t use the Codex sign-in on this worker, because Codex doesn’t keep it in a file. Set Codex to store its credentials in a file, then sign in again.",
        ));
    }
    mainframe_home(data_dir)
}

/// The store a pending chat takes, or `None` when the chat already has one.
fn choose_store(
    store: VendorStore,
    data_dir: &Path,
    owner: Option<&Path>,
) -> Result<Option<VendorStore>, SeamError> {
    match store {
        VendorStore::Owner => Ok(None),
        VendorStore::Mainframe => linked_home(data_dir, owner).map(|_| None),
        VendorStore::Pending => {
            let owner = owner.ok_or_else(missing_owner)?;
            let isolated = mainframe_adapter_codex::home::provision_home(owner, data_dir)
                .map_err(SeamError::new)?;
            Ok(Some(if isolated {
                VendorStore::Mainframe
            } else {
                VendorStore::Owner
            }))
        }
    }
}

pub(crate) async fn prepare_spawn(
    db: &Db,
    data_dir: &Path,
    owner: Option<&Path>,
    chat_id: &str,
) -> Result<(), SeamError> {
    let store = store_for_chat(db, chat_id).await?;
    let owner = owner.map(Path::to_owned);
    let data_dir = data_dir.to_owned();
    let chosen =
        tokio::task::spawn_blocking(move || choose_store(store, &data_dir, owner.as_deref()))
            .await
            .map_err(SeamError::new)??;
    let Some(store) = chosen else {
        return Ok(());
    };
    if store == VendorStore::Owner {
        tracing::warn!(
            chat_id,
            "Codex uses a non-file credential store, using the owner home"
        );
    }
    let chat_id = chat_id.to_owned();
    db.call(move |db| db.chats.select_vendor_store(&chat_id, store))
        .await
        .map_err(SeamError::new)
}

#[cfg(test)]
#[path = "codex_home_tests.rs"]
mod tests;
