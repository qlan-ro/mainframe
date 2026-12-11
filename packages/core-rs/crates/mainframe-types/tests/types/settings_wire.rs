//! Settings and Setup Advisor wire shapes, and defaults that must match the TS
//! constants.

use serde_json::{Value, json};

use super::round_trip;
use mainframe_types::settings::{
    ExecutionMode, GeneralConfig, HistoryReleaseConfig, NotificationConfig, ProviderConfig,
};
use mainframe_types::setup_advisor::{
    AutomationRecommendation, GitHost, ProjectFingerprint, RecommendationCategory,
    RecommendationSource,
};

#[test]
fn settings_defaults_and_names_match_the_ts_side() {
    for (mode, expected) in [
        (ExecutionMode::Default, "default"),
        (ExecutionMode::AcceptEdits, "acceptEdits"),
        (ExecutionMode::Auto, "auto"),
        (ExecutionMode::Yolo, "yolo"),
    ] {
        assert_eq!(mode.as_str(), expected);
        assert_eq!(serde_json::to_value(mode).unwrap(), expected);
    }
    assert_eq!(
        serde_json::to_string(&ProviderConfig::default()).unwrap(),
        "{}"
    );
    assert_eq!(
        serde_json::to_string(&NotificationConfig::default()).unwrap(),
        r#"{"chat":{"taskComplete":true,"sessionError":true,"attentionRequest":true},"permission":{"toolRequest":true,"userQuestion":true,"planApproval":true},"other":{"plugin":true}}"#
    );
    let general = serde_json::to_value(GeneralConfig::default()).unwrap();
    assert_eq!(general["worktreeDir"], ".worktrees");
    assert_eq!(general["updateChannel"], "stable");
    assert_eq!(
        general["defaultAdapterId"],
        Value::Null,
        "always sent, as null"
    );
    assert_eq!(
        serde_json::to_value(HistoryReleaseConfig::default()).unwrap(),
        json!({ "idleMinutes": 10 })
    );
    assert_eq!(
        serde_json::to_value(HistoryReleaseConfig { idle_minutes: None }).unwrap(),
        json!({ "idleMinutes": null }),
        "never is null"
    );
}

#[test]
fn setup_advisor_types_round_trip_camel_case() {
    let rec = json!({
        "id": "mcp-supabase", "category": "mcp", "title": "Supabase MCP server",
        "signal": "@supabase/supabase-js in package.json", "why": "Query Supabase.",
        "command": "claude mcp add supabase", "targetPath": ".claude/settings.json",
        "adapters": ["*"], "provenance": "vendor-official"
    });
    let parsed = round_trip::<AutomationRecommendation>("no source omits the key", rec.clone());
    assert_eq!(parsed.category, RecommendationCategory::Mcp);
    assert_eq!(parsed.source, None);
    let mut no_target = rec.clone();
    no_target.as_object_mut().unwrap().remove("targetPath");
    let parsed = round_trip::<AutomationRecommendation>("no target path", no_target);
    assert_eq!(parsed.target_path, None);
    let mut sourced = rec;
    sourced["source"] = json!({ "repo": "wshobson/agents", "installs": 12345 });
    let parsed = round_trip::<AutomationRecommendation>("source", sourced);
    let source = RecommendationSource {
        repo: "wshobson/agents".into(),
        installs: 12345,
    };
    assert_eq!(parsed.source, Some(source));

    let fingerprint = round_trip::<ProjectFingerprint>(
        "fingerprint",
        json!({
            "languages": ["typescript"], "frameworks": ["react"], "databases": ["supabase"],
            "externalApis": ["stripe"], "testing": ["vitest"], "tooling": ["prettier"],
            "gitHost": "github", "hasClaudeConfig": true, "hasEnvFiles": true,
            "hasLockFiles": true, "dirs": ["src"], "fileCount": 421, "signals": ["TypeScript"]
        }),
    );
    assert_eq!(fingerprint.git_host, Some(GitHost::Github));
    assert_eq!(fingerprint.file_count, 421);
}
