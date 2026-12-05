use super::*;

#[test]
fn duplicate_session_keys_compare_equal_and_adapters_break_ties() {
    let claude: ExternalSession = serde_json::from_value(serde_json::json!({
        "sessionId": "shared-id",
        "adapterId": "claude",
        "projectPath": "/project",
        "createdAt": "2026-12-01T00:00:00Z",
        "modifiedAt": "2026-12-02T00:00:00Z"
    }))
    .unwrap();
    let mut codex = claude.clone();
    codex.adapter_id = "codex".into();

    assert_eq!(
        compare_sessions(&claude, &claude.clone()),
        std::cmp::Ordering::Equal
    );
    let mut rows = [codex, claude.clone(), claude];
    sort_sessions(&mut rows);
    assert_eq!(
        rows.map(|row| row.adapter_id),
        ["claude", "claude", "codex"]
    );
}
