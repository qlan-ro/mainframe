//! A skill selection at the app-server boundary: the `turn/start` a real
//! `CodexSession` writes for it, and the turns it refuses to start.
#![cfg(unix)]
#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::model_support::Fixture;

use mainframe_adapter_api::{AdapterError, AdapterSession};
use mainframe_types::skill::SkillInvocation;
use serde_json::{Value, json};

const PATH: &str = "/repo/.agents/skills/review/SKILL.md";

fn review() -> SkillInvocation {
    SkillInvocation {
        name: "review".into(),
        path: PATH.into(),
    }
}

fn listing(fixture: &Fixture, name: &str, path: &str, enabled: bool) -> Value {
    json!({ "data": [{ "cwd": fixture.project(), "errors": [], "skills": [
        { "name": name, "description": "Review", "path": path, "scope": "repo", "enabled": enabled },
    ] }] })
}

fn requests_named(fixture: &Fixture, method: &str) -> Vec<Value> {
    fixture
        .requests()
        .into_iter()
        .filter(|request| request["method"] == method)
        .collect()
}

#[tokio::test]
async fn an_enabled_skill_rides_turn_start_after_the_text_as_typed() {
    let fixture = Fixture::new();
    fixture.skills(&listing(&fixture, "review", PATH, true));
    let session = fixture.session("gpt-5-codex", false).await;
    session
        .send_skill_message(
            "/review the diff".into(),
            vec![],
            review(),
            Some("m1".into()),
        )
        .await
        .unwrap();

    let [check] = requests_named(&fixture, "skills/list").try_into().unwrap();
    assert_eq!(
        check["params"],
        json!({ "cwds": [fixture.project()], "forceReload": false })
    );
    let [turn] = requests_named(&fixture, "turn/start").try_into().unwrap();
    assert_eq!(
        turn["params"]["input"],
        json!([
            { "type": "text", "text": "/review the diff", "text_elements": [] },
            { "type": "skill", "name": "review", "path": PATH },
        ])
    );
    assert_eq!(turn["params"]["clientUserMessageId"], "m1");
    session.kill().await.unwrap();
}

#[tokio::test]
async fn a_skill_the_app_server_would_ignore_starts_no_turn() {
    let cases = [
        ("disabled", "review", PATH, false),
        ("another file", "review", "/elsewhere/review/SKILL.md", true),
        ("another name at the file", "audit", PATH, true),
    ];
    for (case, name, path, enabled) in cases {
        let fixture = Fixture::new();
        fixture.skills(&listing(&fixture, name, path, enabled));
        let session = fixture.session("gpt-5-codex", false).await;
        let sent = session
            .send_skill_message("/review".into(), vec![], review(), None)
            .await;
        assert!(
            matches!(&sent, Err(AdapterError::DeliveryRejected(why)) if why.contains("review")),
            "{case}: {sent:?}"
        );
        assert!(requests_named(&fixture, "turn/start").is_empty(), "{case}");
        session.kill().await.unwrap();
    }
}
