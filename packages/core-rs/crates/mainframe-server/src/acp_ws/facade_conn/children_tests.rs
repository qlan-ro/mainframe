use mainframe_acp::SessionStream;
use mainframe_types::acp::update::NoticeSeverity;
use serde_json::Value;
use tokio::sync::mpsc;

use super::*;

fn notice() -> Notice {
    Notice::new(NoticeSeverity::Error, "Could not stop the agent")
}

#[test]
fn a_notice_goes_out_only_on_a_session_active_and_announced_here() {
    let (tx, mut rx) = mpsc::unbounded_channel();
    let connection = FacadeConnection::new("mock-cli".to_string(), tx);
    connection.send_notice("chat-1", notice());
    let live = SessionSlot::Live(SessionStream::new(0));
    connection.locked_sessions().insert("chat-1".into(), live);
    connection.send_notice("chat-1", notice());
    connection.activate("chat-1");
    connection.send_notice("chat-1/agent/a1", notice());
    connection.send_notice("chat-1", notice());
    let sent: Value = serde_json::from_str(&rx.try_recv().unwrap()).unwrap();
    assert_eq!(sent["params"]["sessionId"], "chat-1");
    assert_eq!(sent["params"]["update"]["sessionUpdate"], "notice");
    assert!(rx.try_recv().is_err(), "detached, inactive or unannounced");
}
