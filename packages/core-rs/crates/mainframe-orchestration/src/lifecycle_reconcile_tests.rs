use mainframe_types::orchestration::{TaskDelivery, TaskStatus};

use crate::test_fixture::{delegate, fixture};

#[tokio::test(start_paused = true)]
async fn reconciles_completion_while_parent_runs_without_child_event() {
    let f = fixture();
    let out = delegate(&f, &f.ctx, "finish while parent works").await;
    let child = out["childChatId"].as_str().unwrap();
    let pump = f.svc.spawn_event_loop();
    f.port.update(child, |c| c.working = false);
    tokio::task::yield_now().await;
    tokio::time::advance(std::time::Duration::from_secs(5)).await;
    tokio::task::yield_now().await;
    pump.abort();

    let task = &f.tasks.all()[0];
    assert_eq!(task.status, TaskStatus::Completed);
    assert_eq!(task.delivery, TaskDelivery::Owed);
}
