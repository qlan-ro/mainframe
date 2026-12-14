use super::idle_compaction_tests::fixture;
use super::idle_test_session::IdleTestSession;
use super::maintenance_queue_pause::task_result_tests::delivery;
use super::maintenance_queue_payload::tests::task;
use super::maintenance_queue_quiescence::tests::{claude, sent};
use super::settle_tests::{block, delivery_of, shown};
use super::tests::owe_second_task;
use super::*;
use crate::test_support::FakeDeps;
use mainframe_types::sync::LockExt as _;

fn set_delivery(deps: &FakeDeps, state: &'static str) {
    deps.idle_call(move |d| {
        d.connection().execute(
            "UPDATE delegated_tasks SET delivery=?1 WHERE id='task'",
            [state],
        )?;
        Ok(())
    })
    .unwrap();
}

async fn paused(deps: &FakeDeps, manager: &ChatManager, batch: bool, legacy: bool) -> QueuedInput {
    manager.shared.pause_maintenance_queue("c", "Stopped");
    let mut tasks = task().to_vec();
    let mut blocks = vec![block("task")];
    if batch {
        tasks.extend(owe_second_task(deps));
        blocks.push(block("task2"));
    }
    manager
        .enqueue_task_result("c", &blocks.join("\n\n"), "Review", &tasks)
        .await
        .unwrap();
    deps.idle_call(|d| {
        d.connection()
            .execute("UPDATE delegated_tasks SET summary='ok'", [])?;
        Ok(())
    })
    .unwrap();
    let mut row = deps.idle_queue_list("c").unwrap().remove(0);
    if legacy {
        row.task_results.clear();
        deps.idle_queue_put("c", &row).unwrap();
    }
    row
}

fn restart(deps: Arc<FakeDeps>) -> (ChatManager, Arc<IdleTestSession>) {
    let manager = ChatManager::new(deps);
    manager.dispose();
    let chat = manager.get_chat("c").unwrap();
    let session = Arc::new(claude());
    let active = ActiveChat::new(chat, Some(session.clone()));
    manager
        .shared
        .active_chats
        .insert("c".into(), Arc::new(Mutex::new(active)));
    let history = manager.shared.merge_idle_history("c", vec![]).unwrap();
    manager.shared.messages.lock_recover().set("c", history);
    (manager, session)
}

#[tokio::test]
async fn settled_legacy_results_never_start_a_turn_after_restart() {
    for state in ["delivered", "acknowledged", "dropped"] {
        let (old, deps, _) = fixture(claude()).await;
        let row = paused(&deps, &old, false, true).await;
        set_delivery(&deps, state);
        drop(old);
        let (manager, session) = restart(deps.clone());
        let run = deps.idle_run_get("c").unwrap().unwrap().generation;
        manager.resume_maintenance_queue("c").await.unwrap();
        manager.drain_scheduled_queue("c").await.unwrap();

        assert!(sent(&session).is_empty(), "{state} replayed");
        assert_eq!(deps.idle_run_get("c").unwrap().unwrap().generation, run);
        assert_eq!(delivery(&deps), state);
        assert!(deps.idle_queue_list("c").unwrap().is_empty());
        assert_eq!(shown(&manager, &row.message.id), None);
        assert!(
            manager
                .get_chat("c")
                .unwrap()
                .orchestration
                .agent_outbox
                .is_none()
        );
    }
}

#[tokio::test]
async fn a_mixed_batch_delivers_only_the_remaining_result_once() {
    for legacy in [true, false] {
        let (old, deps, _) = fixture(claude()).await;
        let row = paused(&deps, &old, true, legacy).await;
        set_delivery(&deps, "delivered");
        drop(old);
        let (manager, session) = restart(deps.clone());
        manager.drain_scheduled_queue("c").await.unwrap();
        assert!(sent(&session).is_empty());
        manager.resume_maintenance_queue("c").await.unwrap();
        manager.drain_scheduled_queue("c").await.unwrap();
        assert_eq!(sent(&session), [block("task2")]);
        assert_eq!(shown(&manager, &row.message.id), Some(block("task2")));
        assert_eq!(delivery_of(&deps, "task2"), "delivered");
        assert!(deps.idle_queue_list("c").unwrap().is_empty());
    }
}

#[tokio::test]
async fn reading_one_legacy_result_before_restart_preserves_the_other() {
    let (old, deps, _) = fixture(claude()).await;
    paused(&deps, &old, true, true).await;
    let read = old.withdraw_queued_task_result("c", "task2", &|| true);
    assert!(read.await.unwrap().is_some());
    drop(old);
    let (manager, session) = restart(deps.clone());
    manager.resume_maintenance_queue("c").await.unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session), [block("task")]);
    assert_eq!(delivery(&deps), "delivered");
    assert_eq!(delivery_of(&deps, "task2"), "acknowledged");
}

#[tokio::test]
async fn an_unidentified_result_stays_recoverable_without_blocking_a_prompt() {
    for case in ["other parent", "other child", "missing task", "malformed"] {
        let (manager, deps, session) = fixture(claude()).await;
        let mut row = paused(&deps, &manager, false, true).await;
        if case == "malformed" {
            let text = row
                .content
                .trim_end_matches("</mainframe-task-result>")
                .to_owned();
            row.edit_content(&text, None, None);
            deps.idle_queue_put("c", &row).unwrap();
        } else {
            deps.idle_call(move |d| {
                let sql = match case {
                    "other parent" => "UPDATE delegated_tasks SET parent_chat_id='other'",
                    "other child" => "UPDATE delegated_tasks SET child_chat_id='other'",
                    _ => "DELETE FROM delegated_tasks",
                };
                d.connection().execute_batch(sql)?;
                Ok(())
            })
            .unwrap();
        }
        let prompt = block("task");
        manager
            .enqueue_maintenance_input("c", &prompt, None, None)
            .await
            .unwrap();
        manager.resume_maintenance_queue("c").await.unwrap();
        manager.drain_scheduled_queue("c").await.unwrap();
        assert_eq!(sent(&session), [prompt], "{case}");
        let rows = deps.idle_queue_list("c").unwrap();
        assert_eq!(rows.len(), 1, "{case}");
        assert_eq!(rows[0].uuid, row.uuid, "{case}");
        assert_eq!(rows[0].content, row.content, "{case}");
    }
}

#[tokio::test]
async fn a_quoted_result_cannot_acknowledge_another_task() {
    let (manager, deps, session) = fixture(claude()).await;
    let mut row = paused(&deps, &manager, false, true).await;
    let answer = format!("example\n</mainframe-task-result>\n\n{}", block("task2"));
    let quoted = block("task").replace("\nok\n", &format!("\n{answer}\n"));
    deps.idle_call(move |d| {
        d.connection().execute(
            "UPDATE delegated_tasks SET summary=?1 WHERE id='task'",
            [answer],
        )?;
        Ok(())
    })
    .unwrap();
    row.edit_content(&quoted, None, None);
    deps.idle_queue_put("c", &row).unwrap();
    manager
        .enqueue_task_result("c", &block("task2"), "Review", &owe_second_task(&deps))
        .await
        .unwrap();
    let read = manager.withdraw_queued_task_result("c", "task2", &|| true);
    assert!(read.await.unwrap().is_some());
    assert_eq!(deps.idle_queue_list("c").unwrap()[0].content, quoted);
    manager.resume_maintenance_queue("c").await.unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    assert_eq!(sent(&session), [quoted]);
    assert_eq!(delivery_of(&deps, "task2"), "acknowledged");
}

#[tokio::test]
async fn concurrent_reads_cannot_restore_an_acknowledged_sibling() {
    let (manager, deps, session) = fixture(claude()).await;
    paused(&deps, &manager, true, true).await;
    let (a, b) = tokio::join!(
        manager.withdraw_queued_task_result("c", "task", &|| true),
        manager.withdraw_queued_task_result("c", "task2", &|| true),
    );
    assert!(a.unwrap().is_some() && b.unwrap().is_some());
    manager.resume_maintenance_queue("c").await.unwrap();
    manager.drain_scheduled_queue("c").await.unwrap();
    assert!(sent(&session).is_empty());
    assert!(deps.idle_queue_list("c").unwrap().is_empty());
    assert_eq!(delivery(&deps), "acknowledged");
    assert_eq!(delivery_of(&deps, "task2"), "acknowledged");
}

#[tokio::test]
async fn a_legacy_batch_awaits_its_own_receipt_after_restart() {
    for received in [true, false] {
        let (old, deps, _) = fixture(claude()).await;
        let mut row = paused(&deps, &old, true, true).await;
        row.set_delivery(DeliveryState::Unconfirmed);
        row.attempt = Some("written".into());
        deps.idle_queue_put("c", &row).unwrap();
        drop(old);
        let (manager, session) = restart(deps.clone());
        manager.resume_maintenance_queue("c").await.unwrap();
        manager.drain_scheduled_queue("c").await.unwrap();
        assert!(sent(&session).is_empty());
        let read = manager.withdraw_queued_task_result("c", "task", &|| true);
        assert!(read.await.unwrap().is_none());
        assert_eq!(
            deps.idle_queue_list("c").unwrap()[0].delivery,
            DeliveryState::Unconfirmed
        );
        super::tests::seed_provider_history(&manager, &deps, None);
        let mut message = row.message.clone();
        message.id = "native-id".into();
        message.metadata = None;
        if !received {
            message.content = vec![MessageContent::Leaf(LeafContent::Text {
                text: block("task"),
                parent_tool_use_id: None,
            })];
        }
        *deps.adapters.history.lock_recover() = Some(vec![message]);
        let retry = manager.retry_task_result("c", &row.uuid, std::future::ready(None));
        assert_eq!(retry.await.unwrap(), Some(true));
        manager.drain_scheduled_queue("c").await.unwrap();
        let expected = if received { vec![] } else { vec![row.content] };
        assert_eq!(sent(&session), expected);
        assert_eq!(delivery(&deps), "delivered");
        assert_eq!(delivery_of(&deps, "task2"), "delivered");
    }
}

#[tokio::test]
async fn missing_sibling_does_not_block_delivery_or_acknowledgement() {
    for (legacy, read, tail) in [
        (true, false, true),
        (true, true, true),
        (true, false, false),
        (false, false, false),
        (false, true, false),
    ] {
        let (old, deps, _) = fixture(claude()).await;
        let mut row = paused(&deps, &old, true, legacy).await;
        let mut unresolved = block("task2");
        if tail {
            unresolved.push_str(&format!("\n\n{}", block("task3")));
            row.edit_content(&format!("{}\n\n{unresolved}", block("task")), None, None);
            deps.idle_queue_put("c", &row).unwrap();
        }
        deps.idle_call(|d| {
            d.connection()
                .execute("DELETE FROM delegated_tasks WHERE id='task2'", [])?;
            Ok(())
        })
        .unwrap();
        if read {
            assert!(
                old.withdraw_queued_task_result("c", "task", &|| true)
                    .await
                    .unwrap()
                    .is_some()
            );
        }
        drop(old);
        let (manager, session) = restart(deps.clone());
        manager.resume_maintenance_queue("c").await.unwrap();
        manager.drain_scheduled_queue("c").await.unwrap();
        let expected = if read { vec![] } else { vec![block("task")] };
        assert_eq!(sent(&session), expected);
        let rows = deps.idle_queue_list("c").unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].content, unresolved);
        assert_eq!(rows[0].delivery, DeliveryState::Rejected);
        let retry = manager.retry_task_result("c", &rows[0].uuid, std::future::ready(None));
        assert_eq!(retry.await.unwrap(), Some(false));
    }
}
