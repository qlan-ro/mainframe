//! Wire-format tests for the Setup Advisor types: the camelCase field names and
//! the lowercase/kebab-case enum spellings the UI deserializes, plus the
//! round-trips that would break it if a rename slipped through.

use super::*;
use serde_json::json;

fn recommendation() -> serde_json::Value {
    json!({
        "id": "mcp-supabase",
        "category": "mcp",
        "title": "Supabase MCP server",
        "signal": "@supabase/supabase-js in package.json",
        "why": "Query your Supabase project without leaving the session.",
        "command": "claude mcp add --scope project --transport http supabase \"https://mcp.supabase.com/mcp\"",
        "targetPath": ".claude/settings.json",
        "adapters": ["*"],
        "provenance": "vendor-official"
    })
}

fn fingerprint() -> serde_json::Value {
    json!({
        "languages": ["typescript"],
        "frameworks": ["react", "nextjs"],
        "databases": ["supabase"],
        "externalApis": ["stripe"],
        "testing": ["vitest"],
        "tooling": ["prettier"],
        "gitHost": "github",
        "hasClaudeConfig": true,
        "hasEnvFiles": true,
        "hasLockFiles": true,
        "dirs": ["src", "tests"],
        "fileCount": 421,
        "signals": ["TypeScript", "Next.js"]
    })
}

#[test]
fn recommendation_round_trips_camel_case_field_names() {
    let r: AutomationRecommendation = serde_json::from_value(recommendation()).unwrap();
    assert_eq!(r.id, "mcp-supabase");
    assert_eq!(r.category, RecommendationCategory::Mcp);
    assert_eq!(r.target_path.as_deref(), Some(".claude/settings.json"));
    assert_eq!(serde_json::to_value(&r).unwrap(), recommendation());
}

#[test]
fn recommendation_omits_absent_target_path_rather_than_nulling_it() {
    let mut v = recommendation();
    v.as_object_mut().unwrap().remove("targetPath");
    let r: AutomationRecommendation = serde_json::from_value(v.clone()).unwrap();
    assert_eq!(r.target_path, None);
    let out = serde_json::to_value(&r).unwrap();
    assert!(out.get("targetPath").is_none());
    assert_eq!(out, v);
}

#[test]
fn fingerprint_round_trips_camel_case_field_names() {
    let f: ProjectFingerprint = serde_json::from_value(fingerprint()).unwrap();
    assert_eq!(f.external_apis, vec!["stripe".to_string()]);
    assert!(f.has_claude_config);
    assert!(f.has_env_files);
    assert!(f.has_lock_files);
    assert_eq!(f.file_count, 421);
    assert_eq!(f.git_host, Some(GitHost::Github));
    assert_eq!(serde_json::to_value(&f).unwrap(), fingerprint());
}

#[test]
fn recommendation_with_no_source_omits_the_source_key_entirely() {
    let r: AutomationRecommendation = serde_json::from_value(recommendation()).unwrap();
    assert_eq!(r.source, None);
    let out = serde_json::to_string(&r).unwrap();
    assert!(!out.contains("source"));
    let r2: AutomationRecommendation = serde_json::from_str(&out).unwrap();
    assert_eq!(r2.source, None);
}

#[test]
fn recommendation_with_source_serializes_camel_case_repo_and_installs() {
    let mut v = recommendation();
    v["source"] = json!({ "repo": "wshobson/agents", "installs": 12345 });
    let r: AutomationRecommendation = serde_json::from_value(v).unwrap();
    assert_eq!(
        r.source,
        Some(RecommendationSource {
            repo: "wshobson/agents".to_string(),
            installs: 12345,
        })
    );
    let out = serde_json::to_string(&r).unwrap();
    assert!(out.contains("\"source\":{\"repo\":\"wshobson/agents\",\"installs\":12345}"));
}
