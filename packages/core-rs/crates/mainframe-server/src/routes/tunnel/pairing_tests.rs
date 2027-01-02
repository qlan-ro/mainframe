use std::time::Duration;

use axum::http::StatusCode;
use mainframe_runtime::test_support::poll_until;
use serde_json::json;

use super::super::tests::{FakeStore, body_of, ctx_running, ctx_with_stub};
use super::super::{start_with, stop_with};
use super::*;

const QUICK: &str = "#!/bin/sh\necho https://made-up-words.trycloudflare.com\necho 'Registered tunnel connection'\nexec sleep 100\n";
const URL: &str = "https://made-up-words.trycloudflare.com";

async fn pair(ctx: &Arc<AppCtx>, store: &FakeStore) -> StatusCode {
    let body = Some(json!({ "pairing": true }));
    body_of(start_with(ctx, body, store).await).await.0
}

async fn leave(ctx: &Arc<AppCtx>, store: &FakeStore) {
    let body = Some(json!({ "pairing": true }));
    let (status, _) = body_of(stop_with(ctx, body, store).await).await;
    assert_eq!(status, StatusCode::OK);
}

async fn until(condition: impl AsyncFnMut() -> bool) {
    let waited = poll_until(Duration::from_secs(5), Duration::from_millis(20), condition);
    waited.await.unwrap();
}

fn running(ctx: &AppCtx) -> Option<String> {
    ctx.infra.tunnel_manager.get_url("daemon")
}

#[tokio::test]
async fn leaving_closes_the_address_the_pairing_opened_and_saves_nothing() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = ctx_running(dir.path(), QUICK);
    ctx.set_tunnel_url(Some("https://own.example.com".into()));
    let store = FakeStore::default();

    assert_eq!(pair(&ctx, &store).await, StatusCode::OK);
    assert_eq!(running(&ctx).as_deref(), Some(URL));
    leave(&ctx, &store).await;

    assert_eq!(running(&ctx), None);
    assert!(store.saved.lock().unwrap().is_empty());
    let told = ctx.infra.tunnel_url.read().unwrap().clone();
    assert_eq!(told.as_deref(), Some("https://own.example.com"));
}

#[tokio::test]
async fn leaving_never_closes_a_tunnel_that_was_there_or_is_saved_as_on() {
    for already_running in [true, false] {
        let dir = tempfile::tempdir().unwrap();
        let ctx = ctx_with_stub(dir.path());
        let store = FakeStore::holding_named_tunnel();
        if already_running {
            start_with(&ctx, None, &store).await;
        }
        pair(&ctx, &store).await;
        leave(&ctx, &store).await;
        assert!(running(&ctx).is_some(), "running before: {already_running}");
        assert!(store.stored().enabled);
        ctx.infra.tunnel_manager.stop_all().await;
    }
}

#[tokio::test]
async fn the_address_stays_once_a_device_paired_or_the_tunnel_was_turned_on() {
    for paired in [true, false] {
        let dir = tempfile::tempdir().unwrap();
        let ctx = ctx_running(dir.path(), QUICK);
        let store = FakeStore::default();
        pair(&ctx, &store).await;
        if paired {
            keep_with(&ctx, &store).await;
        } else {
            start_with(&ctx, None, &store).await;
        }
        leave(&ctx, &store).await;
        assert_eq!(running(&ctx).as_deref(), Some(URL), "paired: {paired}");
        let saved: Vec<_> = store
            .saved
            .lock()
            .unwrap()
            .iter()
            .map(|c| c.tunnel)
            .collect();
        assert_eq!(saved, [Some(true)]);
        ctx.infra.tunnel_manager.stop_all().await;
    }
}

#[tokio::test]
async fn cancelling_while_the_address_still_opens_leaves_none_behind() {
    let dir = tempfile::tempdir().unwrap();
    let opening = dir.path().join("opening");
    let script = format!("#!/bin/sh\ntouch '{}'\nexec sleep 100\n", opening.display());
    let ctx = ctx_running(dir.path(), &script);
    let store = FakeStore::default();
    let (status, ()) = tokio::join!(pair(&ctx, &store), async {
        until(async || opening.exists()).await;
        leave(&ctx, &store).await;
    });
    assert_ne!(status, StatusCode::OK);
    assert_eq!(running(&ctx), None);
}

#[tokio::test]
async fn an_abandoned_address_closes_by_itself() {
    let dir = tempfile::tempdir().unwrap();
    let ctx = ctx_running(dir.path(), QUICK);
    pair(&ctx, &FakeStore::default()).await;
    let id = ctx.infra.pairing_tunnel.claim(None);
    close_when_abandoned(ctx.clone(), id, Duration::from_millis(50));
    until(async || running(&ctx).is_none()).await;
}
