use std::{cell::RefCell, collections::HashMap, future::Future};

use mainframe_types::transcript::TranscriptLocation;

tokio::task_local! {
    static LOCATIONS: RefCell<HashMap<String, Option<TranscriptLocation>>>;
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
