use std::cell::Cell;

use super::*;

#[tokio::test(start_paused = true)]
async fn a_record_written_after_the_first_read_is_still_found() {
    let reads = Cell::new(0);
    let found = with_retries(|| {
        reads.set(reads.get() + 1);
        let written = reads.get() > 1;
        async move { written.then(|| ClaudeWorkflowRun::new_seed("task", None)) }
    })
    .await;
    assert_eq!(found.map(|run| run.task_id), Some("task".to_string()));
    assert_eq!(reads.get(), 2);
}

#[tokio::test(start_paused = true)]
async fn a_record_that_never_appears_is_read_a_bounded_number_of_times() {
    let reads = Cell::new(0);
    let found = with_retries(|| {
        reads.set(reads.get() + 1);
        async { None }
    })
    .await;
    assert!(found.is_none());
    assert_eq!(reads.get(), RETRY_DELAYS.len() + 1);
}
