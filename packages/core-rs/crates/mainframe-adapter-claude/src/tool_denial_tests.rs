use super::is_denied;
use serde_json::json;

#[test]
fn live_meta_names_the_refused_call() {
    let record = json!({
        "tool_result_meta": [
            { "id": "a", "non_execution_kind": "user-rejected" },
            { "id": "b" },
        ],
    });
    assert!(is_denied(&record, "a", 2, true, "User denied permission"));
    // An entry without a kind ran to completion, whatever its text says.
    assert!(!is_denied(
        &record,
        "b",
        2,
        true,
        "Permission to use Bash has been denied."
    ));
}

#[test]
fn live_meta_aborts_are_not_refusals() {
    for kind in ["interrupted", "cancelled"] {
        let record = json!({ "tool_result_meta": [{ "id": "a", "non_execution_kind": kind }] });
        assert!(
            !is_denied(&record, "a", 1, true, "Interrupted by user"),
            "{kind}"
        );
    }
}

#[test]
fn transcript_stamp_covers_rules_and_auto_mode() {
    for kind in ["user-rejected", "permission-rule", "automode-blocked"] {
        let record = json!({ "toolDenialKind": kind });
        assert!(is_denied(&record, "a", 1, true, "refused"), "{kind}");
    }
    let record = json!({ "toolDenialKind": "interrupted" });
    assert!(!is_denied(
        &record,
        "a",
        1,
        true,
        "The user doesn't want to proceed with this tool use."
    ));
}

#[test]
fn transcript_stamp_names_a_call_only_when_the_record_has_one() {
    let record = json!({ "toolDenialKind": "user-rejected" });
    assert!(!is_denied(&record, "a", 2, true, "refused"));
}

#[test]
fn unstamped_error_falls_back_to_the_refusal_wording() {
    let record = json!({});
    for text in [
        "The user doesn't want to proceed with this tool use. The tool use was rejected.",
        "Permission to use Bash has been denied because Claude Code is running in don't ask mode.",
        "Claude requested permissions to use Edit, but you haven't granted it yet.",
        "User denied permission",
    ] {
        assert!(is_denied(&record, "a", 1, true, text), "{text}");
    }
    assert!(!is_denied(&record, "a", 1, true, "Exit code 1"));
    // An ordinary result that happens to say so is no refusal.
    assert!(!is_denied(
        &record,
        "a",
        1,
        false,
        "Permission to use the API is granted."
    ));
}

#[test]
fn unstamped_failure_sharing_a_refusal_opening_stays_a_failure() {
    let record = json!({});
    for text in [
        "Permission to use the keychain failed: the helper exited with code 2.",
        "Permission for this repository is required: git push returned 403.",
        "User denied permission to the keychain, so the build failed.",
        "Claude requested permissions to use Edit, then the write failed: disk full.",
    ] {
        assert!(!is_denied(&record, "a", 1, true, text), "{text}");
    }
    // The CLI's own templates, with what each fills in.
    for text in [
        "Permission to use Bash with command rm -rf build has been denied.",
        "Permission to use Edit has been denied by your rule Edit(src/**).",
        "Permission to use WebFetch denied by hook: blocked domain",
        "Permission for this action has been denied. Reason: outside the workspace",
        "Permission for this action was denied by the Claude Code auto mode classifier. Reason: risky",
        "Permission for this command was denied by a built-in Claude Code safety check",
        "Permission for this tool use was denied. It requires approval, and this session has no approval surface",
    ] {
        assert!(is_denied(&record, "a", 1, true, text), "{text}");
    }
}

#[test]
fn unstamped_failure_sharing_opening_and_denial_wording_stays_a_failure() {
    let record = json!({});
    for text in [
        "Permission to use the keychain failed because access has been denied by the OS",
        "Permission to use Bash failed: access has been denied by the sandbox.",
        "Permission to use Bash with the helper failed; the token was denied by the server.",
        "Permission for this tool use was denied by the OS keychain.",
        "Permission for this action has been denied by the server: HTTP 403",
        "Permission for this command was denied by the remote: pre-receive hook declined",
    ] {
        assert!(!is_denied(&record, "a", 1, true, text), "{text}");
    }
    // Templates whose fixed clauses close around a filled-in part.
    for text in [
        "Permission to use Bash has been denied",
        "Permission to use mcp__github__push has been denied: a rule covers it.",
        "Permission to use Read with ls -R / has been denied \u{2014} a listing by type reads at scope",
        "Permission for this tool use was denied: it requires interactive approval",
        "The user doesn't want to take this action right now. STOP what you are doing and wait for the user to tell you how to proceed.",
    ] {
        assert!(is_denied(&record, "a", 1, true, text), "{text}");
    }
}
