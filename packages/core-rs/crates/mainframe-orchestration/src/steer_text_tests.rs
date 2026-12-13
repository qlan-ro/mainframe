use super::*;
use crate::ports::TaskStore;

#[derive(Clone, Copy, Debug)]
enum Attempt {
    Live,
    Restart,
    LegacyRestart,
}

async fn partial_read(attempt: Attempt) -> (Fixture, String, String, String) {
    let mut f = fixture();
    let a = delegated(&f).await;
    crate::test_fixture::delegate(&f, &f.ctx, "another").await;
    let b = f.tasks.all().into_iter().find(|t| t.id != a.id).unwrap();
    f.svc.hold("parent", crate::turn_flags::Hold::Boot);
    finish(&f, &a.child_chat_id, "first").await;
    finish(&f, &b.child_chat_id, "second").await;
    f.svc.release("parent");
    f.port.lock().steer_fails = false;
    f.port.lock().steering.outcome = FakeSteer::Unconfirmed;
    f.svc.try_flush("parent").await;
    let body = f.port.lock().steered[0].1.clone();
    assert!(body.contains(&a.id) && body.contains(&b.id));
    if matches!(attempt, Attempt::LegacyRestart) {
        f.tasks
            .set_steer_attempt(
                &[a.id.clone(), b.id.clone()],
                Some("mf-steer-AAECAwQFBgcICQoLDA0ODw"),
            )
            .await
            .unwrap();
    }
    crate::tools::Tool::TaskStatus
        .run(&f.svc, &f.ctx, serde_json::json!({"taskId": a.id}))
        .await
        .unwrap();
    if !matches!(attempt, Attempt::Live) {
        let (svc, ctx) = service_with_tasks(f.port.clone(), f.tasks.clone(), "parent");
        svc.reconcile_boot().await;
        svc.release("parent");
        f.svc = svc;
        f.ctx = ctx;
    }
    (f, a.id, b.id, body)
}

#[tokio::test]
async fn text_only_receipt_survives_partial_acknowledgement_and_restart() {
    for attempt in [Attempt::Live, Attempt::Restart, Attempt::LegacyRestart] {
        let (f, a, b, body) = partial_read(attempt).await;
        f.port.lock().steering.transcript.insert(body);
        parent_idles(&f).await;
        assert!(parent_sends(&f).is_empty(), "{attempt:?}");
        assert_eq!(delivery(&f, &a), TaskDelivery::Acknowledged);
        assert_eq!(delivery(&f, &b), TaskDelivery::Delivered);
    }
}

#[tokio::test]
async fn legacy_misses_send_only_the_owed_result_once() {
    for case in [
        "absent",
        "quoted",
        "answer",
        "child",
        "parent",
        "stale",
        "duplicate",
    ] {
        let (f, a, b, body) = partial_read(Attempt::LegacyRestart).await;
        let mut sibling = f.tasks.find(&a).unwrap();
        let (_, second) = body.split_once("\n\n").unwrap();
        let text = match case {
            "absent" => String::new(),
            "quoted" => {
                let (_, content) = body.split_once('\n').unwrap();
                let quote = content.strip_suffix("\n</mainframe-task-result>").unwrap();
                sibling.summary = Some(quote.into());
                body.clone()
            }
            "answer" => body.replace("first", "different"),
            "child" => body.replace(
                &format!("chat=\"{}\"", sibling.child_chat_id),
                "chat=\"unrelated\"",
            ),
            "parent" => {
                sibling.parent_chat_id = "other".into();
                body.clone()
            }
            "stale" => {
                sibling.updated_at = "2020-01-01T00:00:00.000Z".into();
                body.clone()
            }
            _ => format!("{body}\n\n{second}"),
        };
        f.tasks.update(sibling).await.unwrap();
        f.port.lock().steering.transcript.insert(text);
        parent_idles(&f).await;
        assert_eq!(parent_sends(&f), [second], "{case}");
        assert_eq!(delivery(&f, &b), TaskDelivery::Queued);
    }
}

#[tokio::test]
async fn a_missing_legacy_sibling_keeps_the_steer_recoverable() {
    let (f, a, b, body) = partial_read(Attempt::LegacyRestart).await;
    f.tasks.rows.lock().unwrap().retain(|t| t.id != a);
    f.port.lock().steering.transcript.insert(body);
    parent_idles(&f).await;
    assert!(parent_sends(&f).is_empty());
    assert_eq!(delivery(&f, &b), TaskDelivery::Owed);
    assert_eq!(
        f.svc.agent_outbox("parent")[0].delivery,
        Some(OutboxDelivery::Stalled)
    );
}
