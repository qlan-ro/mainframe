//! `AutomationsEngine::credentials()` must hand out the *same*
//! store instance the engine writes through (the link dialog's
//! `set_credential` flow), not a fresh read of the file. A boot-time
//! snapshot would answer `get("github")` with `None` forever on a fresh
//! install, since the cache is loaded once at construction.

use std::sync::Arc;

use serde_json::json;

use crate::credentials::{CredentialKind, CredentialStore, Credentials, FileCredentialStore};
use crate::engine::HalfLocked;
use crate::engine::test_support::{ask_agent_step, notify_step, set_variable_step, token};
use crate::store::RunStatus;
use crate::testkit::{FakeAgentPort, FakeNotifier};

use super::service_tests::{build_engine_with, engine, notify_input, wait_for_status};

#[tokio::test]
async fn credentials_accessor_sees_writes_made_through_the_engine_instance() {
    let (engine, _sink, _dir) = engine().await;

    let store = engine.credentials();
    assert_eq!(store.get("github").await.unwrap(), None);

    engine
        .credentials
        .set(
            "github",
            Credentials {
                kind: CredentialKind::Token,
                token: "ghp_test".to_string(),
                extra: None,
                refresh_token: None,
                expires_at: None,
            },
        )
        .await
        .unwrap();

    // The same accessor call must observe the write — proving it is not a
    // second store built from a stale on-disk snapshot.
    assert_eq!(
        engine
            .credentials()
            .get("github")
            .await
            .unwrap()
            .map(|c| c.token),
        Some("ghp_test".to_string())
    );
}

/// Later steps get the real value, whether or not a person may see it.
#[tokio::test]
async fn an_answer_and_a_set_value_are_kept_masked_or_not_at_all_when_a_token_cannot_be_read() {
    let dir = tempfile::tempdir().unwrap();
    let readable = FileCredentialStore::load(dir.path().join("credentials.json")).await;
    let own = Credentials::token("own-token".into());
    readable.set("own", own).await.unwrap();
    let not_kept = json!({ "result": "This result was not kept. A stored credential could not be \
        read, so it could not be checked." });
    let stores: [(Arc<dyn CredentialStore>, _, _); 2] = [
        (
            Arc::new(readable),
            json!({ "result": "key=••••••", "chatId": "chat-1" }),
            json!({ "value": "key=••••••" }),
        ),
        (Arc::new(HalfLocked), not_kept.clone(), not_kept),
    ];
    for (n, (store, answer, copy)) in stores.into_iter().enumerate() {
        let notifier = Arc::new(FakeNotifier::default());
        let db = dir.path().join(format!("{n}.db"));
        let engine = build_engine_with(
            &db,
            store,
            Arc::new(FakeAgentPort::completing("key=own-token")),
            Arc::default(),
            notifier.clone(),
        );
        let engine = engine.await;
        let mut input = notify_input("Copy");
        input.definition.steps = vec![
            ask_agent_step("agent", false),
            set_variable_step("copy", "copy", vec![token("agent", "result", None)]),
            notify_step("n1", vec![token("copy", "value", None)]),
        ];
        let automation = engine.create(input).await.unwrap();
        let run = engine.run_manually(&automation.id).await.unwrap();
        let run = wait_for_status(&engine, &run.id, RunStatus::Succeeded).await;

        let kept = |step: &str| json!(run.checkpoint.steps[step].outputs);
        assert_eq!((kept("agent"), kept("copy")), (answer, copy));
        assert_eq!(notifier.bodies(), ["key=own-token"]);
    }
}
