use std::time::Duration;

use mainframe_background_tasks::tracker::{TaskSeed, TerminalUpdate};
use mainframe_types::background_task::{BackgroundTaskToolName, BackgroundWorkKind};

use super::*;
use crate::routes::route_test_support::RouteClient;

#[tokio::test]
async fn a_chat_is_sent_again_when_its_last_command_ends() {
    let (client, _, chat) = RouteClient::with_chat().await;
    let tracker = &client.ctx.core.background_tasks;
    spawn_work_ended_bridge(tracker, &client.ctx.chat.chat_manager);
    let seed = TaskSeed {
        id: "t1".into(),
        kind: BackgroundWorkKind::Bash,
        tool_name: BackgroundTaskToolName::Bash,
        tool_use_id: "u1".into(),
        command: "sleep 60".into(),
        description: String::new(),
        workflow_name: None,
    };
    tracker.start(&chat.id, seed, String::new());
    let mut events = client.ctx.core.broadcast.subscribe();

    tracker.end(&chat.id, "t1", TerminalUpdate::stopped("done"));

    let sent = async {
        loop {
            if let DaemonEvent::ChatUpdated { chat, .. } = events.recv().await.unwrap() {
                break chat.id;
            }
        }
    };
    let sent = tokio::time::timeout(Duration::from_secs(10), sent).await;
    assert_eq!(sent.unwrap(), chat.id);
}
