use std::future::{Future, pending, poll_fn};
use std::task::Poll;

use super::*;
use crate::test_support::FakeDeps;

#[tokio::test]
async fn dropping_a_pending_accept_releases_the_switch_slot() {
    let registry = WorktreeOfferRegistry::new(ChatShared::new(FakeDeps::arc()));
    let chat_id = "chat";
    let path = "/repo/.worktrees/feature";
    registry.seed_pending_for_test(chat_id, path);
    let mut acceptance = Box::pin(async {
        let (_offer, _claim) = registry.claim_accept(chat_id, path).unwrap();
        pending::<()>().await;
    });

    poll_fn(|cx| {
        assert!(acceptance.as_mut().poll(cx).is_pending());
        Poll::Ready(())
    })
    .await;
    assert!(matches!(
        registry.claim_accept(chat_id, path),
        Err(OfferError::SwitchInProgress)
    ));

    drop(acceptance);
    assert!(registry.claim_accept(chat_id, path).is_ok());
}
