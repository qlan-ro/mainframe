//! Deletes that may reach the home folder or a top-level folder, coded as such or not.

use super::*;

/// Except in the last two rows, the reasons are the ones Claude Code 2.1.354 sent.
#[tokio::test]
async fn a_safety_check_is_allowed_however_wide_the_delete_and_whatever_the_wording() {
    let wide = Some("wide_removal");
    #[rustfmt::skip]
    let cases = [
        ("echo ${(M)F:#x}", Some("Claude Code can't be sure it read this command the way the shell will"), None),
        ("rm -rf /top", Some("Dangerous rm operation on critical path: /top"), wide),
        ("rm -rf /tmp", Some("Dangerous rm operation on critical path: /tmp"), None),
        ("rm -rf . && rm -rf /top", Some("Dangerous rm operation on working directory or its ancestor: /a/b"), None),
        ("rm -rf $(echo /top)", Some("Dangerous rm operation on statically-unresolvable target: command substitution output"), None),
        ("rm -rf ${(@)X}", Some("Dangerous rm operation not ruled out — the shell may read this command differently than it was parsed"), None),
        ("a reason we don't know", Some("New wording"), None),
        ("no reason", None, None),
    ];
    for (command, reason, code) in cases {
        let mut chat = Chat::after(&UNATTENDED).await;
        let request = safety_check(
            "Bash",
            json!({
                "input": {"command": command}, "decision_reason": reason,
                "decision_reason_code": code
            }),
        );
        assert!(chat.allows(request), "{command}");
    }
}
