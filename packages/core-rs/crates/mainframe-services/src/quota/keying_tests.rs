use super::*;

#[test]
fn falls_back_to_synthetic_unknown_bucket_when_keyless() {
    assert_eq!(
        compute_quota_key("codex", None),
        format!("codex:{UNKNOWN_ACCOUNT_IDENTITY}")
    );
}
