use std::{cell::RefCell, collections::HashMap, future::Future, path::PathBuf, sync::Arc};

use mainframe_types::transcript::TranscriptLocation;
use tokio::sync::OnceCell;

/// The transcripts of one folder, by the session each belongs to.
#[derive(Debug, Default)]
pub struct FolderSessions {
    pub files: HashMap<String, Vec<String>>,
    /// False when some file could not be placed, so no result may be cached.
    pub complete: bool,
}

type SharedFolder = Arc<OnceCell<Arc<FolderSessions>>>;

tokio::task_local! {
    static LOCATIONS: RefCell<HashMap<String, Option<TranscriptLocation>>>;
    static FOLDERS: RefCell<HashMap<PathBuf, SharedFolder>>;
}

/// Lists each folder once for everything `operation` reads. Only for a request that covers many sessions: a file
/// added while it runs is seen by the next one. Each session's own files are still checked on every read.
pub async fn share_folders<T>(operation: impl Future<Output = T>) -> T {
    FOLDERS.scope(RefCell::default(), operation).await
}

pub async fn folder(
    directory: PathBuf,
    list: impl Future<Output = FolderSessions>,
) -> Arc<FolderSessions> {
    let shared = FOLDERS.try_with(|folders| {
        let mut folders = folders.borrow_mut();
        Arc::clone(folders.entry(directory).or_default())
    });
    match shared {
        Ok(shared) => {
            let listed = async { Arc::new(list.await) };
            Arc::clone(shared.get_or_init(|| listed).await)
        }
        Err(_) => Arc::new(list.await),
    }
}

pub async fn scope<T>(operation: impl Future<Output = T>) -> T {
    LOCATIONS.scope(RefCell::default(), operation).await
}

pub async fn scope_if_needed<T>(operation: impl Future<Output = T>) -> T {
    if LOCATIONS.try_with(|_| ()).is_ok() {
        operation.await
    } else {
        scope(operation).await
    }
}

pub async fn locate(
    thread_id: &str,
    lookup: impl Future<Output = Option<TranscriptLocation>>,
) -> Option<TranscriptLocation> {
    if let Ok(Some(location)) =
        LOCATIONS.try_with(|entries| entries.borrow().get(thread_id).cloned())
    {
        return location;
    }
    let location = lookup.await;
    /* expected */
    let _ = LOCATIONS.try_with(|entries| {
        entries
            .borrow_mut()
            .insert(thread_id.to_owned(), location.clone());
    });
    location
}
