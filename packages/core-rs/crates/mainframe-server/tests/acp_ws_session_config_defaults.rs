//! What a chat's options show once the provider's defaults change in Settings.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use serde_json::json;

use crate::acp_ws_session_config::{current, join, mock_server, new_session, set};
use crate::model_session::ModelSession;
use crate::support::facade::FacadeServer;

async fn set_default(facade: &FacadeServer, key: &'static str, value: &'static str) {
    let db = &facade.server.ctx.core.db;
    db.call(move |db| db.settings.set("provider", key, value))
        .await
        .unwrap();
}

#[tokio::test]
async fn a_chat_saved_without_a_mode_shows_the_mode_its_agent_starts_in() {
    let facade = mock_server().await;
    set_default(&facade, "mock-cli.defaultMode", "yolo").await;

    let (_new, _, created) = new_session(&facade).await;
    assert_eq!(current(&created, "mode"), "yolo", "{created}");
    let (_old, saved) = join(&facade, &facade.chat_id).await;
    assert_eq!(current(&saved, "mode"), "default", "{saved}");
}

#[tokio::test]
async fn a_live_session_shows_the_tuning_it_runs_at_until_it_is_tuned_again() {
    let fixture = ModelSession::cold(Some("claude-opus-5-5"), None, "").await;
    let facade = &fixture.0;
    set_default(facade, "claude.defaultEffort", "high").await;
    fixture.resume().await;
    set_default(facade, "claude.defaultEffort", "low").await;
    set_default(facade, "claude.defaultFast", "true").await;

    let (mut ws, running) = join(facade, &facade.chat_id).await;
    assert_eq!(current(&running, "effort"), "high", "{running}");
    assert_eq!(current(&running, "fast"), false, "{running}");

    let on = json!(true);
    let (_, reply) = set(&mut ws, 2, &facade.chat_id, "adaptive_thinking", on).await;
    let tuned = &reply["result"]["configOptions"];
    assert_eq!(current(tuned, "effort"), "low", "{reply}");
    assert_eq!(current(tuned, "fast"), true, "{reply}");
    fixture.stop().await;
}
