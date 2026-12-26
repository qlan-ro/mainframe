//! Ends a download that has stopped, for example because the computer slept.

use std::future::Future;
use std::time::Duration;

use tokio::sync::watch;

pub(super) const LIMIT: Duration = Duration::from_secs(60);

/// `None` once `progress` has not moved for `limit`.
pub(super) async fn unless_stalled<T>(
    mut download: impl Future<Output = T> + Unpin,
    mut progress: watch::Receiver<u64>,
    limit: Duration,
) -> Option<T> {
    loop {
        tokio::select! {
            done = &mut download => return Some(done),
            moved = tokio::time::timeout(limit, progress.changed()) => match moved {
                Ok(Ok(())) => {}
                Ok(Err(_)) => return Some(download.await),
                Err(_) => return None,
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_slow_download_finishes_and_one_that_stops_is_given_up() {
        let limit = Duration::from_millis(250);
        for (stops, expected) in [(false, Some("app")), (true, None)] {
            let (progress, seen) = watch::channel(0);
            let download = async move {
                for _ in 0..5 {
                    tokio::time::sleep(Duration::from_millis(60)).await;
                    progress.send_modify(|received| *received += 1);
                }
                if stops {
                    std::future::pending::<()>().await;
                }
                "app"
            };
            let done = unless_stalled(std::pin::pin!(download), seen, limit).await;
            assert_eq!(done, expected, "stops: {stops}");
        }
    }
}
