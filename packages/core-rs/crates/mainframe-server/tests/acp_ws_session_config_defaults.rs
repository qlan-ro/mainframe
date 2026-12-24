//! What a chat's options show once the provider's defaults change in Settings.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::acp_ws_session_config::{current, join, mock_server, new_session};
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
