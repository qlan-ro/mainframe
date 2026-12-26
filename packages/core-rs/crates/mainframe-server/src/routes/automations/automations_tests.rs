//! Automations, their runs and interactions, the action catalog and stored
//! credentials, over the mounted app and a real engine.

use std::time::Duration;

use mainframe_runtime::test_support::poll_until;
use serde_json::{Value, json};

use super::output_preview;
use crate::routes::automations_test_support::{AutomationsHarness, automations_ctx, notify_body};

#[path = "folder_tests.rs"]
mod folder;

/// Starts a run and waits until the run view reports `status`.
async fn run_until(h: &AutomationsHarness, automation_id: &str, status: &str) -> String {
    let start = format!("POST /api/automations/{automation_id}/runs");
    let (accepted, started) = h.client.send(&start, "").await;
    assert_eq!(accepted, 202, "{started}");
    let run = started["data"]["id"].as_str().unwrap().to_string();
    wait_status(h, &run, status).await;
    run
}

async fn wait_status(h: &AutomationsHarness, run: &str, status: &str) {
    let view = format!("GET /api/automation-runs/{run}");
    let settled = async || h.client.data(&view, "").await["run"]["status"] == status;
    let settled = poll_until(Duration::from_secs(10), Duration::from_millis(5), settled);
    settled
        .await
        .unwrap_or_else(|_| panic!("{run} never became {status}"));
}

#[tokio::test]
async fn an_automation_is_created_read_replaced_and_toggled() {
    let h = automations_ctx().await;
    let id = h.create(notify_body("Before", json!([]))).await;
    let listed = h.client.data("GET /api/automations", "").await;
    assert_eq!(listed.as_array().unwrap().len(), 1);
    assert_eq!(listed[0]["enabled"], true);

    let one = format!("/api/automations/{id}");
    let after = notify_body("After", json!([]));
    let updated = h.client.data(&format!("PUT {one}"), after).await;
    assert_eq!(updated["name"], "After");
    let toggle = format!("PATCH {one}/enabled");
    let toggled = h.client.data(&toggle, r#"{"enabled":false}"#).await;
    assert_eq!(toggled["enabled"], false);

    let stored = h.client.data(&format!("GET {one}"), "").await;
    assert_eq!(stored["name"], "After");
    assert_eq!(stored["enabled"], false);
    assert_eq!(stored["definition"]["steps"][0]["kind"], "notify");
}

#[tokio::test]
async fn the_list_scopes_to_a_project_plus_the_automations_every_project_may_run() {
    let h = automations_ctx().await;
    h.create(notify_body("everywhere", json!([]))).await;
    for project in ["a", "b"] {
        let mut body = notify_body(project, json!([]));
        body["scope"] = json!("project");
        body["projectId"] = json!(project);
        h.create(body).await;
    }
    for (query, expected) in [("", "a b everywhere"), ("?projectId=a", "a everywhere")] {
        let route = format!("GET /api/automations{query}");
        let listed = h.client.data(&route, "").await;
        let listed = listed.as_array().unwrap().iter();
        let mut names: Vec<&str> = listed.map(|a| a["name"].as_str().unwrap()).collect();
        names.sort();
        assert_eq!(names.join(" "), expected, "{query}");
    }
}

#[tokio::test]
async fn a_schedule_preview_gives_the_next_two_runs() {
    let h = automations_ctx().await;
    let every = r#"{"type":"every_n_hours","n":4}"#;
    let route = "POST /api/automation-schedule/preview";
    let runs = &h.client.data(route, every).await["nextRuns"];
    assert!(runs[0].as_i64() < runs[1].as_i64(), "{runs}");
    let never = json!({ "type": "daily", "at": "25:00" });
    let (status, refused) = h.client.send(route, never).await;
    assert_eq!(status, 400, "{refused}");
}

#[tokio::test]
async fn a_request_that_cannot_be_served_names_the_reason() {
    let h = automations_ctx().await;
    let mut broken = notify_body("Broken", json!([]));
    let body = broken.to_string();
    let malformed = r#"
        POST /api/automations | {nope | invalid automation body
        POST /api/automation-schedule/preview | {nope | Invalid request body
        PATCH /api/automations/ghost/enabled | {"enabled":"yes"} | body must be { enabled: boolean }
        POST /api/automation-interactions/ghost/respond | {"nope":true} | body must be { response: object }
        # Webhook secrets are stored under labels the credential routes refuse.
        GET /api/automation-credentials/webhook:h1 | | invalid label 'webhook:h1': must match ^[a-zA-Z0-9_-]+$
        PUT /api/automation-credentials/webhook:h1 | {"token":"x"} | invalid label 'webhook:h1': must match ^[a-zA-Z0-9_-]+$
        DELETE /api/automation-credentials/webhook:h1 | | invalid label 'webhook:h1': must match ^[a-zA-Z0-9_-]+$
    "#;
    h.client.assert_refused(400, malformed).await;
    let missing = format!(
        r#"GET /api/automations/ghost | | automation not found
        PUT /api/automations/ghost | {body} | automation not found
        GET /api/automation-runs/ghost | | run not found
        POST /api/automation-runs/ghost/cancel | | run not found
        POST /api/automation-interactions/ghost/respond | {{"response":{{}}}} | interaction not found: ghost"#
    );
    h.client.assert_refused(404, &missing).await;

    broken["definition"]["steps"] = json!([]);
    let (status, refused) = h.client.send("POST /api/automations", broken).await;
    assert_eq!(status, 400);
    assert_eq!(refused["success"], false);
    let error = json!({ "level": "error", "stepId": null, "message": "Add at least one step." });
    assert_eq!(refused["errors"], json!([error]));

    let once = json!({ "id": "t1", "kind": "schedule", "onMissed": "skip",
        "schedule": { "type": "once", "at": "" } });
    let mut empty = notify_body("Empty", json!([once]));
    empty["definition"]["steps"][0]["message"] = json!([]);
    let (status, refused) = h.client.send("POST /api/automations", empty).await;
    assert_eq!(status, 400);
    let errors = json!([
        { "level": "error", "stepId": null, "triggerId": "t1",
          "message": "Pick a date and time for the one-off run." },
        { "level": "error", "stepId": "n1", "message": "Write the message to send." },
    ]);
    assert_eq!(refused["errors"], errors);
}

#[tokio::test]
async fn a_manual_run_is_accepted_and_its_view_has_the_step_timeline() {
    let h = automations_ctx().await;
    let id = h.create(notify_body("Runner", json!([]))).await;
    let run = run_until(&h, &id, "succeeded").await;
    assert_eq!(h.runs(&id).await[0]["status"], "succeeded");

    let view = h
        .client
        .data(&format!("GET /api/automation-runs/{run}"), "")
        .await;
    let timeline = view["timeline"].as_array().unwrap();
    assert_eq!(timeline.len(), 1);
    assert_eq!(timeline[0]["stepRef"], "n1");
    assert_eq!(timeline[0]["kind"], "notify");
    assert_eq!(timeline[0]["status"], "succeeded");
}

#[tokio::test]
async fn a_run_leaves_mainframes_own_files_alone() {
    let h = automations_ctx().await;
    let data_dir = &h.client.ctx.core.data_dir;
    std::fs::create_dir_all(data_dir).unwrap();
    let own = data_dir.join("config.json");
    std::fs::write(&own, "kept to itself").unwrap();
    for (action, params) in [
        ("files.read", json!({ "path": [own] })),
        ("files.write", json!({ "path": [own], "content": ["x"] })),
        ("files.append", json!({ "path": [own], "content": ["x"] })),
    ] {
        let mut body = notify_body(action, json!([]));
        body["definition"]["steps"] = json!([
            { "id": "f1", "kind": "run_action", "actionId": action, "params": params }
        ]);
        let id = h.create(body).await;
        let run = run_until(&h, &id, "failed").await;
        let view = format!("GET /api/automation-runs/{run}");
        let view = h.client.data(&view, "").await.to_string();
        assert!(
            view.contains("cannot use Mainframe's own folders"),
            "{view}"
        );
        assert!(!view.contains("kept to itself"), "{view}");
    }
    assert_eq!(std::fs::read_to_string(&own).unwrap(), "kept to itself");
    std::fs::remove_dir_all(data_dir).unwrap();
}

#[tokio::test]
async fn a_waiting_run_is_answered_once_or_cancelled_or_deleted_with_its_automation() {
    let h = automations_ctx().await;
    let mut form = notify_body("Form", json!([]));
    form["definition"]["steps"] = json!([{
        "id": "form", "kind": "ask_me", "title": "Check-in",
        "fields": [{ "key": "mood", "type": "text", "required": false }]
    }]);
    let id = h.create(form).await;

    let answered = run_until(&h, &id, "waiting").await;
    let pending = h.client.data("GET /api/automation-interactions", "").await;
    assert_eq!(pending[0]["status"], "pending");
    assert_eq!(pending[0]["fields"][0]["key"], "mood");
    let interaction = pending[0]["id"].as_str().unwrap();
    let respond = format!("POST /api/automation-interactions/{interaction}/respond");
    let answer = r#"{"response":{"mood":"good"}}"#;
    h.client.data(&respond, answer).await;
    wait_status(&h, &answered, "succeeded").await;
    let again = format!("{respond} | {answer} | interaction already answered");
    h.client.assert_refused(409, &again).await;

    let cancelled = run_until(&h, &id, "waiting").await;
    let cancel = format!("POST /api/automation-runs/{cancelled}/cancel");
    h.client.data(&cancel, "").await;
    wait_status(&h, &cancelled, "cancelled").await;

    let deleted = run_until(&h, &id, "waiting").await;
    h.client
        .data(&format!("DELETE /api/automations/{id}"), "")
        .await;
    let gone = format!(
        "GET /api/automations/{id} | | automation not found
        GET /api/automation-runs/{deleted} | | run not found"
    );
    h.client.assert_refused(404, &gone).await;
}

#[test]
fn an_output_preview_over_32k_is_a_marker_instead_of_partial_json() {
    let preview = |text: &str| output_preview(json!({ "out": text }).as_object());
    assert_eq!(output_preview(None), None);
    assert_eq!(preview("x").unwrap(), r#"{"out":"x"}"#);
    let blob = "y".repeat(40 * 1024);
    assert_eq!(preview(&blob).unwrap(), "[truncated — 40970 bytes]");
}

#[tokio::test]
async fn the_action_catalog_has_builtins_and_connectors_but_no_mcp_actions() {
    let h = automations_ctx().await;
    let actions = h.client.data("GET /api/automation-actions", "").await;
    let actions = actions.as_array().unwrap().iter();
    let ids: Vec<&str> = actions.map(|a| a["id"].as_str().unwrap()).collect();
    for id in [
        "run_command",
        "files.read",
        "github.create_pr",
        "notion.add_row",
    ] {
        assert!(ids.contains(&id), "{id} missing from {ids:?}");
    }
    assert!(!ids.iter().any(|id| id.starts_with("mcp:")), "{ids:?}");
}

#[tokio::test]
async fn a_stored_credential_is_read_back_without_its_token_until_deleted() {
    let h = automations_ctx().await;
    let github = "/api/automation-credentials/github";
    let put = format!("PUT {github}");
    h.client.data(&put, r#"{"token":"tok_secret"}"#).await;
    let all = h.client.data("GET /api/automation-credentials", "").await;
    assert_eq!(all, json!({ "labels": ["github"] }));
    let one: Value = h.client.data(&format!("GET {github}"), "").await;
    assert_eq!(one, json!({ "label": "github", "kind": "token" }));
    h.client.data(&format!("DELETE {github}"), "").await;
    let gone = format!("GET {github} | | credential not found");
    h.client.assert_refused(404, &gone).await;
}

#[tokio::test]
async fn deleting_an_automation_removes_only_its_run_chats_and_delegates() {
    use crate::routes::route_test_support::{create_chat, create_project, new_chat};

    let h = automations_ctx().await;
    let ctx = &h.client.ctx;
    let project = create_project(ctx, "run-chat-deletion").await;
    let id = h.create(notify_body("Remove", json!([]))).await;
    let keep = h.create(notify_body("Keep", json!([]))).await;
    let first = run_until(&h, &id, "succeeded").await;
    let last = run_until(&h, &id, "succeeded").await;
    let other = run_until(&h, &keep, "succeeded").await;
    let chat = async |run_id: Option<String>| {
        let mut input = new_chat(&project.id);
        input.automation_run_id = run_id;
        create_chat(ctx, input).await.id
    };
    let parent = chat(Some(first.clone())).await;
    let child = chat(Some(first)).await;
    let (a, b) = (parent.clone(), child.clone());
    ctx.core
        .db
        .call(move |db| db.chats.set_agent_lineage(&b, &a, Some(&a)))
        .await
        .unwrap();
    let later = chat(Some(last)).await;
    let retained = [chat(None).await, chat(Some(other)).await];
    let status = async |chat: &str| h.client.send(&format!("GET /api/chats/{chat}"), "").await.0;
    assert_eq!(status(&parent).await, 200);
    h.client
        .data(&format!("DELETE /api/automations/{id}"), "")
        .await;
    for removed in [parent, child, later] {
        assert_eq!(status(&removed).await, 404);
    }
    for kept in retained {
        assert_eq!(status(&kept).await, 200);
    }
}
