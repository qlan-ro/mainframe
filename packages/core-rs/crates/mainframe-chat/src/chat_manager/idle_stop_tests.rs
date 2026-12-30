//! A Stop while no turn runs: one that ends everything still ends the chat's
//! live background tasks, while one that ends the turn alone, as ACP's
//! `session/cancel` asks, changes nothing.

use mainframe_types::adapter::InterruptOutcome;
use mainframe_types::background_task::{
    BackgroundTask, BackgroundTaskStatus, BackgroundTaskToolName, BackgroundWorkKind,
};
use mainframe_types::sync::LockExt as _;

use super::idle_compaction_tests::fixture;
use super::idle_test_session::IdleTestSession;
use crate::test_support::FakeDeps;

pub(super) fn running_shell() -> BackgroundTask {
    BackgroundTask {
        id: "b1".into(),
        kind: BackgroundWorkKind::Bash,
        tool_name: BackgroundTaskToolName::Bash,
        tool_use_id: "use-b1".into(),
        command: "make".into(),
        description: "Building".into(),
        output_path: None,
        started_at: 1,
        ended_at: None,
        status: BackgroundTaskStatus::Running,
        last_output_line: None,
        summary: None,
        usage: None,
        recovered: None,
        foreground: false,
        workflow_name: None,
        run_id: None,
        port: None,
    }
}

fn kills(deps: &FakeDeps) -> Vec<String> {
    let order = deps.workspace.order.lock_recover();
    order
        .iter()
        .filter(|e| e.starts_with("kill:"))
        .cloned()
        .collect()
}

#[tokio::test(flavor = "multi_thread")]
async fn an_idle_stop_ends_live_tasks_only_when_it_stops_everything() {
    let (manager, deps, _) = fixture(IdleTestSession::new()).await;
    let nothing = InterruptOutcome::NothingToStop;
    assert_eq!(manager.stop_chat("c").await.unwrap(), nothing);
    *deps.emitter.live_tasks.lock_recover() = vec![running_shell()];

    assert_eq!(manager.stop_turn("c").await.unwrap(), nothing);
    assert!(kills(&deps).is_empty(), "{:?}", kills(&deps));
    assert_eq!(
        manager.stop_chat("c").await.unwrap(),
        InterruptOutcome::Stopped
    );
    assert_eq!(kills(&deps), ["kill:c:no-wt"]);
    let mut permissions = manager.shared.permissions.lock_recover();
    assert!(
        !permissions.clear_interrupted("c"),
        "an idle Stop left the next turn marked as interrupted"
    );
}
