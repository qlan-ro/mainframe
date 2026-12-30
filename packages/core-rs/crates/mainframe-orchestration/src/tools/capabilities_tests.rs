use mainframe_types::adapter::EffortLevel::{High, Low};
use mainframe_types::model_choice::CliDefaults;
use serde_json::json;

use super::*;
use crate::input::golden::{fixture_keys, schema_properties};
use crate::ports::LaunchDefaults;
use crate::test_support::{FakePort, service_with};

#[test]
fn schema_matches_the_input_struct() {
    let def = definition();
    let accept = json!({});
    assert_eq!(schema_properties(&def.input_schema), fixture_keys(&accept));
    assert!(parse_args::<Input>(accept).is_ok());
    assert!(parse_args::<Input>(Value::Null).is_ok());
    assert!(parse_args::<Input>(json!({ "extra": 1 })).is_err());
}

#[tokio::test]
async fn reports_caller_depth_modes_and_adapters() {
    let port = FakePort::new();
    let mut root = port.add_chat("root");
    root.permission_mode = ExecutionMode::AcceptEdits;
    port.put(root);
    let mut child = port.add_chat("child");
    child.created_by_chat_id = Some("root".into());
    child.permission_mode = ExecutionMode::AcceptEdits;
    port.put(child);
    let (svc, ctx) = service_with(port, "child");
    let out = run(&svc, &ctx, json!({})).await.unwrap();
    assert_eq!(out["caller"]["depth"], 1);
    assert_eq!(
        out["allowedPermissionModes"]["claude"],
        json!(["default", "acceptEdits"])
    );
    assert_eq!(out["adapters"][0]["id"], "claude");
    assert_eq!(out["limits"]["launchesRemaining"], 20);
    assert_eq!(out["limits"]["maxSingleWaitMs"], MAX_SINGLE_WAIT_MS);
    // One meaning per allowed mode, keyed the same way as
    // `allowedPermissionModes`, and non-empty.
    assert_eq!(
        out["permissionModeMeanings"]["claude"]
            .as_object()
            .unwrap()
            .keys()
            .cloned()
            .collect::<std::collections::HashSet<_>>(),
        ["default", "acceptEdits"]
            .into_iter()
            .map(String::from)
            .collect::<std::collections::HashSet<_>>()
    );
    assert!(
        !out["permissionModeMeanings"]["claude"]["default"]
            .as_str()
            .unwrap()
            .is_empty()
    );
}

#[tokio::test]
async fn only_a_chat_without_a_project_is_told_the_projects() {
    for (project, expected) in [
        ("p", Value::Null),
        (NO_PROJECT_ID, json!([{ "id": "p", "name": "Project p" }])),
    ] {
        let port = FakePort::new();
        port.add_chat("caller");
        port.update("caller", |c| c.project_id = project.into());
        let (svc, ctx) = service_with(port, "caller");
        let out = run(&svc, &ctx, json!({})).await.unwrap();
        assert_eq!(out["projects"], expected);
    }
}

#[tokio::test]
async fn allowed_permission_modes_are_per_adapter_not_one_flat_list() {
    // A Codex caller in `acceptEdits` (effective rank 1, same as
    // `default` on Codex) must see `default` and `acceptEdits` allowed
    // on Codex, but never `auto` — Codex has no distinct auto mode
    // (`auto_mode: false`) even though its effective rank for `auto`
    // happens to match — and only up through Claude's own rank-1 mode
    // on Claude.
    let port = FakePort::new();
    port.lock().adapters.push(crate::ports::AdapterView {
        id: "codex".into(),
        name: "Codex".into(),
        installed: true,
        available: true,
        unavailable_reason: None,
        models: vec![],
        steer: false,
        auto_mode: false,
    });
    let mut caller = port.add_chat("caller");
    caller.adapter_id = "codex".into();
    caller.permission_mode = ExecutionMode::AcceptEdits;
    port.put(caller);
    let (svc, ctx) = service_with(port, "caller");
    let out = run(&svc, &ctx, json!({})).await.unwrap();
    assert_eq!(
        out["allowedPermissionModes"]["codex"],
        json!(["default", "acceptEdits"])
    );
    assert_eq!(
        out["allowedPermissionModes"]["claude"],
        json!(["default", "acceptEdits"])
    );
}

#[tokio::test]
async fn each_model_lists_its_efforts_and_each_adapter_the_effort_its_user_configured() {
    let cli = |effort| {
        Some(CliDefaults {
            model: None,
            effort,
        })
    };
    let port = FakePort::new();
    port.add_chat("caller");
    port.lock().adapters[0].models[0].default_effort = Some(Low);
    let (svc, ctx) = service_with(port.clone(), "caller");
    for (case, effort, cli, expected, reads) in [
        (
            "provider setting",
            Some(Low),
            cli(Some(High)),
            json!("low"),
            0,
        ),
        ("CLI configuration", None, cli(Some(High)), json!("high"), 1),
        ("nothing configured", None, cli(None), Value::Null, 1),
        ("unreadable", None, None, json!("unknown"), 1),
    ] {
        let ultracode = effort.is_some();
        let defaults = LaunchDefaults {
            effort,
            ultracode,
            ..Default::default()
        };
        port.lock().defaults.insert("claude".into(), defaults);
        port.lock().cli.insert("claude".into(), cli);
        port.lock().cli_reads = 0;
        let out = run(&svc, &ctx, json!({})).await.unwrap();
        let adapter = &out["adapters"][0];
        assert_eq!(adapter["defaultEffort"], expected, "{case}");
        assert_eq!(adapter["defaultUltracode"], ultracode, "{case}");
        assert_eq!(port.lock().cli_reads, reads, "{case}");
        let model = &adapter["models"][0];
        assert_eq!(model["supportedEfforts"], json!(["low", "high"]));
        assert_eq!(model["defaultEffort"], "low");
    }
}
