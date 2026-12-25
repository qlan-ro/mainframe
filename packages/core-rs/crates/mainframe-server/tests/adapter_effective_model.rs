#![allow(
    clippy::unwrap_used,
    clippy::expect_used,
    reason = "Test assertions and scenarios"
)]

use crate::support;

use mainframe_adapter_claude::adapter::ClaudeAdapter;
use mainframe_adapter_codex::CodexAdapter;
use mainframe_types::chat::{Chat, NO_PROJECT_ID, NewChat};
use serde_json::{Value, json};
use std::sync::Arc;
use support::spawn_test_server;

#[tokio::test]
async fn resolves_the_configured_executable_in_the_project_directory() {
    let server = spawn_test_server(None).await;
    server
        .ctx
        .core
        .adapter_registry
        .register(Arc::new(ClaudeAdapter::default()));
    let dir = tempfile::tempdir().unwrap();
    let exe = dir.path().join("claude-stub");
    mainframe_runtime::test_support::write_shell_script(&exe, r#"#!/bin/sh
read -r request
case "$request" in *get_settings*) ;; *) exit 1;; esac
case " $* " in *" --model "*) exit 1;; esac
model=$(cat selected-model)
printf '{"type":"control_response","response":{"request_id":"effective-model","subtype":"success","response":{"applied":{"model":"%s"}}}}\n' "$model"
"#).unwrap();
    std::fs::write(dir.path().join("selected-model"), "claude-fable-5-1").unwrap();
    let path = dir.path().to_string_lossy().into_owned();
    let executable = exe.to_string_lossy().into_owned();
    let project = server
        .ctx
        .core
        .db
        .call(move |db| {
            db.settings
                .set("provider", "claude.executablePath", &executable)?;
            db.projects.create(&path, None)
        })
        .await
        .unwrap();
    let response: Value = reqwest::get(server.http_url(&format!(
        "/api/adapters/claude/effective-model?projectId={}",
        project.id
    )))
    .await
    .unwrap()
    .json()
    .await
    .unwrap();
    assert_eq!(response["data"], "claude-fable-5-1");
    let missing =
        reqwest::get(server.http_url("/api/adapters/claude/effective-model?projectId=missing"))
            .await
            .unwrap();
    assert_eq!(missing.status(), reqwest::StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn stopped_chat_has_no_observed_model() {
    let h = support::facade::spawn_facade_server(Arc::new(ClaudeAdapter::default())).await;
    let dir = tempfile::tempdir().unwrap();
    let exe = dir.path().join("claude-stub");
    mainframe_runtime::test_support::write_shell_script(&exe, r#"#!/bin/sh
read -r request
printf '%s\n' '{"type":"control_response","response":{"request_id":"effective-model","subtype":"success","response":{"applied":{"model":"configured-fable"}}}}'
"#).unwrap();
    let executable = exe.to_string_lossy().into_owned();
    h.server
        .ctx
        .core
        .db
        .call(move |db| {
            db.settings
                .set("provider", "claude.executablePath", &executable)
        })
        .await
        .unwrap();
    let response: Value = reqwest::get(h.server.http_url(&format!(
        "/api/adapters/claude/effective-model?chatId={}",
        h.chat_id
    )))
    .await
    .unwrap()
    .json()
    .await
    .unwrap();
    assert_eq!(response["data"], Value::Null);
}

#[tokio::test]
async fn provider_read_preserves_a_model_missing_from_the_catalog() {
    let server = spawn_test_server(None).await;
    server
        .ctx
        .core
        .adapter_registry
        .register(Arc::new(ClaudeAdapter::default()));
    server.ctx.core.adapter_registry.seed_static_snapshots();
    server
        .ctx
        .core
        .db
        .call(|db| {
            db.settings
                .set("provider", "claude.defaultModel", "custom-opus")
        })
        .await
        .unwrap();
    let response: Value = reqwest::get(server.http_url("/api/settings/providers"))
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(response["data"]["claude"]["defaultModel"], "custom-opus");
}

/// An app-server that answers `config/read` with its directory's `config.json`; empty fails it.
fn write_config_stub(exe: &std::path::Path) {
    mainframe_runtime::test_support::write_python_script(
        exe,
        r#"import json
for line in sys.stdin:
    req = json.loads(line)
    if 'id' not in req: continue
    reply = {'id': req['id'], 'result': {}}
    if req['method'] == 'config/read':
        config = open('config.json').read()
        if config: reply['result'] = {'config': json.loads(config)}
        else: reply = {'id': req['id'], 'error': {'message': 'unreadable'}}
    print(json.dumps(reply), flush=True)
"#,
    )
    .unwrap();
}

/// A Codex stub in `dir` with a project there, and a chat that belongs to none.
async fn place_codex(server: &support::TestServer, dir: &std::path::Path) -> (String, Chat) {
    let registry = &server.ctx.core.adapter_registry;
    registry.register(Arc::new(CodexAdapter::default()));
    let exe = dir.join("codex-stub");
    write_config_stub(&exe);
    let path = dir.to_string_lossy().into_owned();
    let executable = exe.to_string_lossy().into_owned();
    let placed = server.ctx.core.db.call(move |db| {
        db.settings
            .set("provider", "codex.executablePath", &executable)?;
        let chat = db.chats.create(&NewChat {
            project_id: NO_PROJECT_ID.into(),
            adapter_id: "codex".into(),
            scratch_root: Some(path.clone()),
            ..Default::default()
        })?;
        Ok((db.projects.create(&path, None)?.id, chat))
    });
    placed.await.unwrap()
}

#[tokio::test]
async fn cli_defaults_tell_an_unset_effort_from_an_unreadable_configuration() {
    let server = spawn_test_server(None).await;
    let dir = tempfile::tempdir().unwrap();
    let (project, loose) = place_codex(&server, dir.path()).await;
    let scratch = loose.scratch_path.unwrap();
    std::fs::create_dir_all(&scratch).unwrap();
    let get = async |query: String| {
        let url = format!("/api/adapters/codex/cli-defaults?{query}");
        let response = reqwest::get(server.http_url(&url)).await.unwrap();
        let status = response.status().as_u16();
        let body: Value = response.json().await.unwrap();
        (status, body["data"].clone())
    };
    let loose = format!("chatId={}", loose.id);
    for (config, expected) in [
        (
            r#"{"model":"m","model_reasoning_effort":"high"}"#,
            (200, json!({ "model": "m", "effort": "high" })),
        ),
        (
            r#"{"model":"m"}"#,
            (200, json!({ "model": "m", "effort": null })),
        ),
        ("", (502, Value::Null)),
    ] {
        for (directory, query) in [
            (dir.path(), format!("projectId={project}")),
            // Both clients send the hidden project of a chat without one.
            (
                std::path::Path::new(&scratch),
                format!("{loose}&projectId={NO_PROJECT_ID}"),
            ),
        ] {
            std::fs::write(directory.join("config.json"), config).unwrap();
            assert_eq!(get(query.clone()).await, expected, "{config} at {query}");
            std::fs::remove_file(directory.join("config.json")).unwrap();
        }
    }
    assert_eq!(get("projectId=missing".into()).await.0, 404);
    assert_eq!(get(format!("{loose}&projectId={project}")).await.0, 400);
}

#[tokio::test]
async fn a_picked_folder_is_where_the_cli_reads_its_configuration() {
    let server = spawn_test_server(None).await;
    let dir = tempfile::tempdir().unwrap();
    place_codex(&server, dir.path()).await;
    let [first, second, outside] = ["first", "second", "outside"].map(|name| {
        let folder = dir.path().join(name);
        std::fs::create_dir(&folder).unwrap();
        let config = json!({ "model": name, "model_reasoning_effort": "high" });
        std::fs::write(folder.join("config.json"), config.to_string()).unwrap();
        folder.to_string_lossy().into_owned()
    });
    let named = reqwest::Client::new()
        .post(server.http_url("/api/projects/named"))
        .json(&json!({ "name": "Two", "folders": [first, second] }));
    let named: Value = named.send().await.unwrap().json().await.unwrap();
    let project = format!("projectId={}", named["data"]["id"].as_str().unwrap());
    for (query, status, model) in [
        (project.clone(), 200, json!("first")),
        (format!("{project}&folder={second}"), 200, json!("second")),
        (format!("{project}&folder={outside}"), 400, Value::Null),
        (format!("folder={second}"), 400, Value::Null),
        (
            format!("{project}&folder={second}&chatId=c"),
            400,
            Value::Null,
        ),
    ] {
        for (route, field) in [
            ("cli-defaults", "/data/model"),
            ("effective-model", "/data"),
        ] {
            let url = server.http_url(&format!("/api/adapters/codex/{route}?{query}"));
            let response = reqwest::get(url).await.unwrap();
            assert_eq!(response.status().as_u16(), status, "{route}?{query}");
            let body: Value = response.json().await.unwrap();
            let answered = body.pointer(field).unwrap_or(&Value::Null);
            assert_eq!(answered, &model, "{route}?{query}");
        }
    }
}
