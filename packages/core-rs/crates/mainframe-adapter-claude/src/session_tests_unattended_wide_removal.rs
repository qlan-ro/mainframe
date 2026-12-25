//! Deletes that may reach the home folder or a top-level folder, coded as such or not.

use super::*;

/// Except in the last row, the reasons are the ones Claude Code 2.1.354 sent.
#[tokio::test]
async fn a_command_that_may_remove_a_top_level_folder_is_not_allowed() {
    let wide = Some("wide_removal");
    #[rustfmt::skip]
    let cases = [
        ("echo ${(M)F:#x}", UNREADABLE, None, true),
        ("rm -rf /top", "Dangerous rm operation on critical path: /top", wide, false),
        ("rm -rf /tmp", "Dangerous rm operation on critical path: /tmp", None, false),
        ("rm -rf . && rm -rf /top", "Dangerous rm operation on working directory or its ancestor: /a/b", None, false),
        ("rm -rf $(echo /top)", "Dangerous rm operation on statically-unresolvable target: command substitution output", None, false),
        ("rm -rf ${(@)X}", "Dangerous rm operation not ruled out — the shell may read this command differently than it was parsed", None, false),
        ("a reason we don't know", "New wording", None, false),
    ];
    for (command, reason, code, allowed) in cases {
        let mut chat = Chat::after(&UNATTENDED).await;
        let request = safety_check(
            "Bash",
            json!({
                "input": {"command": command}, "decision_reason": reason,
                "decision_reason_code": code
            }),
        );
        assert_eq!(chat.allows(request), allowed, "{command}");
    }

    for (tool, input, allowed) in [
        ("Monitor", json!({"command": "x"}), false),
        ("Edit", json!({"file_path": "/a/.git/config"}), true),
    ] {
        let mut chat = Chat::after(&UNATTENDED).await;
        let fields = json!({"input": input, "decision_reason": null});
        let request = safety_check(tool, fields);
        assert_eq!(chat.allows(request), allowed, "{tool} without a reason");
    }
}
