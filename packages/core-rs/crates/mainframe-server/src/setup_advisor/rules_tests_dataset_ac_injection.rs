//! The injected fingerprint must still recommend something real, and the
//! payload must never reach a `command`.

use mainframe_types::setup_advisor::ProjectFingerprint;

use super::super::super::all;
use crate::setup_advisor::recommend::recommend;

const INJECTION: &str = "; rm -rf ~";

/// Second half of the injection check: evaluate the full dataset against both a
/// benign and a malicious fingerprint and confirm every fired rule's `command`
/// is byte-identical to the dataset's own constant — the sanitizer must never
/// touch `command`, only `signal`.
#[test]
fn every_fired_commands_bytes_match_its_declared_constant_benign_and_malicious() {
    let benign = ProjectFingerprint {
        databases: vec!["postgres".to_string()],
        tooling: vec!["prettier".to_string()],
        has_claude_config: true,
        ..Default::default()
    };
    let malicious = ProjectFingerprint {
        databases: vec!["postgres".to_string(), INJECTION.to_string()],
        tooling: vec!["prettier".to_string(), INJECTION.to_string()],
        frameworks: vec![INJECTION.to_string()],
        external_apis: vec![INJECTION.to_string()],
        has_claude_config: true,
        ..Default::default()
    };

    let dataset = all();
    for fp in [&benign, &malicious] {
        for r in recommend(fp) {
            let rule = dataset
                .iter()
                .find(|rule| rule.id == r.id)
                .unwrap_or_else(|| panic!("recommendation `{}` has no matching rule", r.id));
            assert_eq!(
                rule.command, r.command,
                "rule `{}` command diverged from its declared constant",
                r.id
            );
        }
    }
}
