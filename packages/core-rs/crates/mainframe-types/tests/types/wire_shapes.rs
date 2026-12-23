//! Wire shapes of the smaller public types: renames, tags, and which absent
//! fields are omitted versus sent as `null`. A byte-exact round trip of the
//! minimal JSON proves an absent optional stays absent.

use serde_json::{Value, json};

use super::{rejects, round_trip, round_trip_str};
use mainframe_types::adapter::{
    AdapterInfo, ControlRequest, EffortLevel, ExternalSessionPage, ForkSource, SessionResult,
};
use mainframe_types::api::{ApiResponse, ApiResponseEmpty};
use mainframe_types::command::CustomCommand;
use mainframe_types::context::SessionMention;
use mainframe_types::device::DeviceRow;
use mainframe_types::git::{BranchInfo, DeleteBranchResult, PullResult};
use mainframe_types::host::daemon_target::{DaemonMeta, DaemonScheme};
use mainframe_types::host::host_bridge::{PreviewDevice, PreviewOpts};
use mainframe_types::host::host_contract::{Notify, TerminalCreateOpts, UpdateStatus};
use mainframe_types::launch::LaunchConfiguration;
use mainframe_types::plugin::{ChatEvent, PluginCapability, PluginManifestUi, PublicDaemonEvent};
use mainframe_types::skill::{Skill, SkillScope};
use mainframe_types::suggestion::Suggestion;
use mainframe_types::transcript::{TranscriptResolution, TranscriptUnavailableReason};

#[test]
fn adapter_shapes_round_trip() {
    round_trip::<ControlRequest>(
        "control request",
        json!({"requestId": "r1", "toolName": "Bash", "toolUseId": "t1", "input": { "command": "rm" },
            "suggestions": [{"type": "addRules", "rules": [{ "toolName": "Bash", "ruleContent": "rm *" }],
                "behavior": "allow", "destination": "session"}],
            "decisionReason": "Destructive"}),
    );
    round_trip::<ControlRequest>(
        "control request without reason",
        json!({"requestId": "r1", "toolName": "Bash", "toolUseId": "t1", "input": {}, "suggestions": []}),
    );
    let info = json!({"id": "codex", "name": "Codex", "description": "d", "installed": true, "models": [],
        "capabilities": { "planMode": false, "autoMode": false, "noPersistence": false, "fork": false },
        "forkUnavailableReason": "Needs Codex CLI 0.143.0", "executableSource": "config"});
    round_trip::<AdapterInfo>("fork unavailable reason", info);
    round_trip::<ForkSource>(
        "fork last turn",
        json!({"sourceSessionId": "s", "lastTurnId": "turn_9"}),
    );
    let older = round_trip::<ForkSource>("fork older payload", json!({"sourceSessionId": "s"}));
    assert_eq!(older.last_turn_id, None);
    assert_eq!(
        round_trip_str::<EffortLevel>("xhigh", "\"xhigh\""),
        EffortLevel::Xhigh
    );
    round_trip::<ExternalSessionPage>(
        "null next offset",
        json!({ "sessions": [], "total": 0, "nextOffset": null }),
    );
    round_trip::<SessionResult>(
        "no context tokens",
        json!({ "subtype": "success", "is_error": false }),
    );
    round_trip::<SessionResult>(
        "context tokens",
        json!({ "contextTokens": 12345, "is_error": false }),
    );
    let null: SessionResult = serde_json::from_value(json!({ "contextTokens": null })).unwrap();
    assert_eq!(null.context_tokens, None);
    assert!(
        !serde_json::to_string(&null)
            .unwrap()
            .contains("contextTokens")
    );
}

#[test]
fn api_envelope_keeps_success_and_shape_consistent() {
    let ok = round_trip::<ApiResponseEmpty>("empty ok", json!({ "success": true }));
    assert!(matches!(ok, ApiResponseEmpty::Ok(_)));
    let err =
        round_trip::<ApiResponseEmpty>("empty err", json!({ "success": false, "error": "no" }));
    assert!(matches!(err, ApiResponseEmpty::Err(_)));
    rejects::<ApiResponse<i64>>("ok shape failed", json!({ "success": false, "data": 1 }));
    rejects::<ApiResponse<Value>>("err shape ok", json!({ "success": true, "error": "no" }));
    rejects::<ApiResponseEmpty>("empty failed", json!({ "success": false }));
}

#[test]
fn small_types_keep_their_exact_bytes() {
    round_trip_str::<BranchInfo>("branch", r#"{"name":"main","current":true}"#);
    let pull = r#"{"status":"success","summary":{"changes":3,"insertions":10,"deletions":2}}"#;
    assert!(matches!(
        round_trip_str::<PullResult>("pull", pull),
        PullResult::Success { .. }
    ));
    let up_to_date = round_trip_str::<PullResult>("up to date", r#"{"status":"up-to-date"}"#);
    assert!(matches!(up_to_date, PullResult::UpToDate));
    let not_merged = r#"{"status":"not-merged","message":"m"}"#;
    let deleted = round_trip_str::<DeleteBranchResult>("not merged", not_merged);
    assert!(matches!(deleted, DeleteBranchResult::NotMerged { .. }));
    let device =
        r#"{"deviceId":"d1","deviceName":"laptop","createdAt":"c","lastSeen":"l","authEpoch":3}"#;
    let row = round_trip_str::<DeviceRow>("device row", device);
    assert_eq!((row.auth_epoch, row.device.device_id.as_str()), (3, "d1"));
    let skill = r#"{"id":"s1","adapterId":"claude","name":"r","displayName":"R","description":"d","scope":"plugin","filePath":"/p","content":"c"}"#;
    assert_eq!(
        round_trip_str::<Skill>("skill", skill).scope,
        SkillScope::Plugin
    );
    round_trip_str::<CustomCommand>(
        "command",
        r#"{"name":"review","description":"Review","source":"mainframe"}"#,
    );
    round_trip_str::<SessionMention>(
        "mention",
        r#"{"id":"m1","kind":"agent","source":"auto","name":"planner","timestamp":"t"}"#,
    );
    round_trip_str::<LaunchConfiguration>(
        "launch",
        r#"{"name":"dev","runtimeExecutable":"pnpm","runtimeArgs":["dev"],"port":null,"url":null}"#,
    );
    let resolved = TranscriptResolution::Resolved {
        chat_id: "c1".into(),
        path: "/p".into(),
    };
    let unavailable = TranscriptResolution::Unavailable {
        chat_id: "c2".into(),
        reason: TranscriptUnavailableReason::NeverStarted,
    };
    assert_eq!(
        serde_json::to_string(&[resolved, unavailable]).unwrap(),
        r#"[{"state":"resolved","chatId":"c1","path":"/p"},{"state":"unavailable","chatId":"c2","reason":"never-started"}]"#
    );
}

#[test]
fn plugin_shapes_round_trip() {
    round_trip::<PluginCapability>("public events", json!("daemon:public-events"));
    round_trip::<PluginCapability>("read content", json!("chat:read:content"));
    let single: PluginManifestUi =
        serde_json::from_str(r#"{"zone":"left-top","label":"Files"}"#).unwrap();
    assert!(matches!(single, PluginManifestUi::Single(_)));
    let multi: PluginManifestUi = serde_json::from_str(
        r#"[{"zone":"left-top","label":"Files"},{"zone":"fullview","label":"Board"}]"#,
    )
    .unwrap();
    assert!(matches!(multi, PluginManifestUi::Multi(_)));
    let completed = r#"{"type":"chat.completed","chatId":"c1","projectId":"p1","cost":0.0842,"durationMs":1200}"#;
    let event = round_trip_str::<PublicDaemonEvent>("completed", completed);
    assert!(matches!(event, PublicDaemonEvent::ChatCompleted { .. }));
    let added = r#"{"type":"message.added","chatId":"c1","message":{"id":"m1","chatId":"c1","type":"user","content":[],"timestamp":"t"}}"#;
    let event = round_trip_str::<ChatEvent>("message added", added);
    assert!(matches!(event, ChatEvent::MessageAdded { .. }));
}

#[test]
fn host_shapes_round_trip_and_validate() {
    let remote = r#"{"id":"r1","kind":"remote","label":"Server","host":"box:31415"}"#;
    assert!(
        round_trip_str::<DaemonMeta>("meta", remote)
            .validate()
            .is_ok()
    );
    let http =
        r#"{"id":"r1","kind":"remote","label":"Server","host":"127.0.0.1:1","scheme":"http"}"#;
    assert_eq!(
        round_trip_str::<DaemonMeta>("http", http).scheme,
        Some(DaemonScheme::Http)
    );
    let empty_host = r#"{"id":"x","kind":"local","label":"l","host":""}"#;
    assert!(
        serde_json::from_str::<DaemonMeta>(empty_host)
            .unwrap()
            .validate()
            .is_err()
    );

    let opts = r#"{"id":"t1","cwd":"/tmp","cols":80,"rows":24}"#;
    assert!(
        round_trip_str::<TerminalCreateOpts>("terminal", opts)
            .validate()
            .is_ok()
    );
    rejects::<TerminalCreateOpts>("terminal missing size", json!({"id":"t1","cwd":"/tmp"}));
    let zero_cols = r#"{"id":"t1","cwd":"/tmp","cols":0,"rows":24}"#;
    assert!(
        serde_json::from_str::<TerminalCreateOpts>(zero_cols)
            .unwrap()
            .validate()
            .is_err()
    );

    round_trip_str::<Notify>("notify", r#"{"title":"hi"}"#);
    let downloading = r#"{"state":"downloading","percent":42.5}"#;
    let status = round_trip_str::<UpdateStatus>("downloading", downloading);
    assert!(matches!(status, UpdateStatus::Downloading { .. }));
    let status = round_trip_str::<UpdateStatus>("not available", r#"{"state":"not-available"}"#);
    assert!(matches!(status, UpdateStatus::NotAvailable));
    assert_eq!(
        serde_json::to_string(&PreviewOpts::default()).unwrap(),
        "{}"
    );
    let preview = round_trip_str::<PreviewOpts>("preview", r#"{"device":"mobile"}"#);
    assert_eq!(preview.device, Some(PreviewDevice::Mobile));
}

#[test]
fn suggestions_require_a_known_tint_and_a_prefill() {
    let valid = json!({"icon": "git-compare", "tint": "accent", "title": "Review",
        "meta": "git · 3 files", "prefill": "Review the changes."});
    assert!(
        round_trip::<Suggestion>("valid", valid.clone())
            .validate()
            .is_ok()
    );
    let mut green = valid.clone();
    green["tint"] = json!("green");
    rejects::<Suggestion>("unknown tint", green);
    let mut no_prefill = valid.clone();
    no_prefill.as_object_mut().unwrap().remove("prefill");
    rejects::<Suggestion>("missing prefill", no_prefill);
    let list: Vec<Suggestion> =
        serde_json::from_value(json!([valid.clone(), valid.clone()])).unwrap();
    assert_eq!(list.len(), 2);
    rejects::<Vec<Suggestion>>("not an array", valid);
}
