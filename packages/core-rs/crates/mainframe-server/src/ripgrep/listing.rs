//! One walk of a folder answers the searches typed in a row.

use std::collections::HashMap;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use futures_util::FutureExt as _;
use futures_util::future::{BoxFuture, Shared};
use mainframe_types::sync::LockExt as _;
use tokio::time::Instant;

use super::ListFilesOptions;

/// How long after its walk began a listing may answer a search. A change made since is not in it.
const MAX_AGE: Duration = Duration::from_secs(2);

pub(super) type Key = (String, ListFilesOptions);
pub(crate) type Files = Arc<Vec<String>>;

struct Listing {
    started: Instant,
    files: Shared<BoxFuture<'static, Files>>,
}

static LISTINGS: LazyLock<Mutex<HashMap<Key, Listing>>> = LazyLock::new(Mutex::default);

/// The walk outlives the search that started it, so one that is given up leaves it to the next.
pub(super) async fn shared(key: Key, walk: impl FnOnce() -> Vec<String> + Send + 'static) -> Files {
    let files = {
        let mut listings = LISTINGS.lock_recover();
        match listings.get(&key) {
            Some(listing) if listing.started.elapsed() < MAX_AGE => listing.files.clone(),
            _ => {
                let started = Instant::now();
                let files = tokio::task::spawn_blocking(walk)
                    .map(|files| Arc::new(files.unwrap_or_default()))
                    .boxed()
                    .shared();
                tokio::spawn(forget(key.clone(), started));
                let listing = Listing {
                    started,
                    files: files.clone(),
                };
                listings.insert(key, listing);
                files
            }
        }
    };
    files.await
}

/// Frees the listing, even while its walk is stuck.
async fn forget(key: Key, started: Instant) {
    tokio::time::sleep_until(started + MAX_AGE).await;
    let mut listings = LISTINGS.lock_recover();
    if listings.get(&key).is_some_and(|l| l.started == started) {
        listings.remove(&key);
    }
}

#[cfg(test)]
#[path = "listing_tests.rs"]
mod tests;
