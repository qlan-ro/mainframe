//! A config change the live session refuses: the client gets the reason, the
//! chat keeps its choice and no peer hears of a change.
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use serde_json::json;

use crate::acp_ws_session_config::{current, join, update_where, values};
use crate::model_session::ModelSession;
use crate::support::facade::request;

#[tokio::test]
async fn a_model_the_cli_refuses_leaves_every_peer_on_the_old_choice() {
    let fixture = ModelSession::new().await;
    let chat_id = fixture.0.chat_id.clone();
    let (mut a, before) = join(&fixture.0, &chat_id).await;
    let (mut b, _) = join(&fixture.0, &chat_id).await;
    assert_eq!(current(&before, "model"), "default");
    let running = fixture.running_model().await;
    let refused = values(&before, "model")
        .into_iter()
        .find(|value| value != "default" && running != value.as_str())
        .unwrap();
    let root = &fixture.0.server.ctx.core.data_dir;
    std::fs::write(root.join("refused-model"), &refused).unwrap();

    let params =
        json!({ "sessionId": chat_id, "configId": "model", "type": "id", "value": refused });
    let reply = request(&mut a, 2, "session/set_config_option", params).await;
    assert_eq!(reply["error"]["code"], -32602, "{reply}");
    let reason = reply["error"]["message"].as_str().unwrap();
    assert!(reason.ends_with("Model unavailable"), "{reason}");
    assert_eq!(fixture.saved_model().await, "default");

    // The next list either peer hears is the plan change, still on the old model.
    let params =
        json!({ "sessionId": chat_id, "configId": "plan", "type": "boolean", "value": true });
    let planned = request(&mut a, 3, "session/set_config_option", params).await;
    let planned = planned["result"]["configOptions"].clone();
    assert_eq!(current(&planned, "model"), "default");
    assert_eq!(update_where(&mut b, &chat_id, |_| true).await, planned);
    fixture.stop().await;
}
