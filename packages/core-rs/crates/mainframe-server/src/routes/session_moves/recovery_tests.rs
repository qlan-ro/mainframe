use super::*;
use mainframe_runtime::test_support::poll_until;
use std::time::Duration;

#[tokio::test]
async fn resolving_a_lost_commit_blocks_only_that_attempt_after_restart() {
    let pair = Pair::start().await;
    let receipt = pair.stage().await;
    let resolve = format!("POST {}/resolve", pair.origin);
    for _ in 0..2 {
        assert!(pair.source.data(&resolve, &receipt).await.is_null());
    }
    let discard = format!("POST {}/discard", pair.target);
    assert_eq!(pair.dest.data(&discard, &receipt).await, true);
    let (source, _) = worker(&pair.mac).await;
    let commit = format!("POST {}/commit", pair.origin);
    let mut body = json!({"check":pair.check,"link":pair.link()});
    assert_eq!(source.send(&commit, &body).await.0, 409);
    assert!(
        source
            .data(&format!("GET {}", pair.origin), "")
            .await
            .is_null()
    );
    body["link"]["moveId"] = json!("retry_123456789012345678901");
    assert_eq!(source.data(&commit, &body).await, body["link"]);
    assert_eq!(source.data(&resolve, &receipt).await, body["link"]);
}

#[tokio::test]
async fn recover_changed_worktree_only_after_reviewing_the_latest_files() {
    let pair = Pair::start().await;
    let receipt = pair.stage().await;
    let body = json!({"check":pair.check,"link":pair.link()});
    pair.source
        .data(&format!("POST {}/commit", pair.origin), body)
        .await;
    let activate = format!("POST {}/activate", pair.target);
    let review = format!("POST {}/review", pair.target);
    let path = pair.moved().join("new.txt");
    std::fs::write(&path, "created after commit").unwrap();
    assert_eq!(pair.dest.send(&activate, &receipt).await.0, 409);
    let snapshot = pair.dest.data(&review, &receipt).await;
    assert!(
        snapshot["git"]["unstaged"]["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|entry| entry["path"] == "new.txt")
    );
    let mut accepted = receipt.clone();
    accepted["reviewedFingerprint"] = snapshot["git"]["manifest"]["fingerprint"].clone();
    std::fs::write(&path, "same count but edited").unwrap();
    assert_eq!(pair.dest.send(&activate, &accepted).await.0, 409);
    assert_no_chat(&pair.dest).await;
    accepted["reviewedFingerprint"] =
        pair.dest.data(&review, &receipt).await["git"]["manifest"]["fingerprint"].clone();
    let chat = pair.dest.data(&activate, &accepted).await;
    assert_eq!(chat["worktreePath"], pair.moved().to_str().unwrap());
    assert_eq!(pair.dest.data(&activate, receipt).await["id"], chat["id"]);
    assert_eq!(
        std::fs::read_to_string(path).unwrap(),
        "same count but edited"
    );
}

#[tokio::test]
async fn destination_only_edits_can_exceed_the_transfer_limit() {
    use rand::Rng;
    let pair = Pair::start().await;
    let receipt = pair.stage().await;
    let mut bytes = vec![0_u8; mainframe_git::MAX_PAYLOAD_BYTES + 1024];
    rand::rng().fill_bytes(&mut bytes);
    let path = pair.moved().join("local.dat");
    std::fs::write(&path, &bytes).unwrap();
    let review = format!("POST {}/review", pair.target);
    let snapshot = pair.dest.data(&review, &receipt).await;
    let mut accepted = receipt.clone();
    accepted["reviewedFingerprint"] = snapshot["git"]["manifest"]["fingerprint"].clone();
    let activate = format!("POST {}/activate", pair.target);
    let chat = pair.dest.data(&activate, &accepted).await;
    assert_eq!(chat["worktreePath"], pair.moved().to_str().unwrap());
    assert!(std::fs::read(path).unwrap() == bytes);
}

#[tokio::test]
async fn branch_and_next_step_cannot_change_on_retry() {
    let mut pair = Pair::start().await;
    let stage = format!("POST {}/stage", pair.target);
    pair.staged["branch"] = json!("feat/review");
    pair.staged["nextStep"] = json!("Run the tests");
    for (key, value) in [("branch", " "), ("nextStep", "")] {
        let mut blank = pair.staged.clone();
        blank[key] = json!(value);
        assert_eq!(pair.dest.send(&stage, blank).await.0, 400, "{key}");
    }
    let receipt = pair.stage().await;
    for key in ["branch", "nextStep"] {
        let mut altered = pair.staged.clone();
        altered[key] = json!("different");
        assert_eq!(pair.dest.send(&stage, altered).await.0, 409, "{key}");
    }
    pair.dest
        .data(&format!("POST {}/activate", pair.target), &receipt)
        .await;
    let project = pair.project.clone();
    let stored = pair
        .dest
        .ctx
        .core
        .db
        .call(move |db| mainframe_db::continuations::find(db.connection(), &project, MOVE_ID))
        .await
        .unwrap()
        .unwrap();
    assert!(stored.contents.is_none());
    assert_eq!(stored.branch.as_deref(), Some("feat/review"));
    assert_eq!(stored.next_step, None, "claimed when it was sent");
}

#[tokio::test]
async fn staging_again_finishes_an_import_the_worker_stopped() {
    let pair = Pair::start().await;
    let receipt = pair.stage().await;
    let marker = format!(".git/worktrees/move-{MOVE_ID}/mainframe-continuation");
    std::fs::write(pair.server.join(marker), "importing").unwrap();
    std::fs::remove_file(pair.moved().join("file.txt")).unwrap();
    assert_eq!(pair.stage().await, receipt);
    let file = std::fs::read_to_string(pair.moved().join("file.txt"));
    assert_eq!(file.unwrap(), "fourth");
}

#[tokio::test]
async fn an_import_outlives_the_request_that_started_it() {
    use axum::extract::{Path, State};
    let pair = Pair::start().await;
    pair.send_files().await;
    let body = serde_json::to_vec(&pair.staged).unwrap();
    let ctx = pair.dest.ctx.clone();
    let mut request = Box::pin(super::super::destination::stage(
        State(ctx),
        Path(pair.project.clone()),
        crate::routes::body::RequestJson::from_bytes(body),
    ));
    let waiting =
        std::future::poll_fn(|cx| std::task::Poll::Ready(request.as_mut().poll(cx).is_pending()));
    assert!(waiting.await);
    drop(request);
    let file = pair.moved().join("file.txt");
    let imported = async || std::fs::read_to_string(&file).is_ok_and(|text| text == "fourth");
    let (wait, step) = (Duration::from_secs(10), Duration::from_millis(20));
    assert!(poll_until(wait, step, imported).await.is_ok());
}
