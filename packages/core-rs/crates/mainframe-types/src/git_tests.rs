use super::*;

#[test]
fn branch_info_omits_optionals() {
    let json = r#"{"name":"main","current":true}"#;
    let b: BranchInfo = serde_json::from_str(json).unwrap();
    assert!(b.current);
    assert_eq!(serde_json::to_string(&b).unwrap(), json);
}

#[test]
fn pull_result_success_tagged() {
    let json = r#"{"status":"success","summary":{"changes":3,"insertions":10,"deletions":2}}"#;
    let r: PullResult = serde_json::from_str(json).unwrap();
    matches!(r, PullResult::Success { .. });
    assert_eq!(serde_json::to_string(&r).unwrap(), json);
}

#[test]
fn pull_result_up_to_date_unit_variant() {
    let json = r#"{"status":"up-to-date"}"#;
    let r: PullResult = serde_json::from_str(json).unwrap();
    assert!(matches!(r, PullResult::UpToDate));
    assert_eq!(serde_json::to_string(&r).unwrap(), json);
}

#[test]
fn delete_branch_result_kebab_variants() {
    let json = r#"{"status":"not-merged","message":"branch not fully merged"}"#;
    let r: DeleteBranchResult = serde_json::from_str(json).unwrap();
    assert!(matches!(r, DeleteBranchResult::NotMerged { .. }));
    assert_eq!(serde_json::to_string(&r).unwrap(), json);
}
