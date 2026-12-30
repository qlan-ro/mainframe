//! Shell commands that Claude Code stops because of a delete, or because it can't read them.

use super::*;

const UNREADABLE: &str = "Claude Code can't be sure it read this command the way the shell will, so it can't rule out a dangerous removal.";

/// Without `interrupt`, so the agent goes on.
pub(super) fn refused_with_advice() -> Value {
    let advice = "Mainframe did not run this. It contains a delete, and Mainframe can't tell that it is safe. Nothing was changed. Write the delete again with plain rm, as a separate command with nothing else in it and with full, literal paths, on one line, without variables, wildcards, loops, links, comments or redirects. If the path is outside the project and temp folders, or is the project folder itself, any .git, or a git checkout or worktree, ask the person to delete it. If the command only mentions a delete, write that text with a file tool or leave it out.";
    answered(json!({"behavior": "deny", "toolUseID": "tu-1", "message": advice}))
}

/// Except where noted, the reasons are the ones Claude Code 2.1.354 sent.
#[tokio::test]
async fn a_shell_command_is_refused_only_when_its_delete_is_unclear() {
    let wide = Some("wide_removal");
    let not_ruled_out = "Dangerous rm operation not ruled out — the shell may read this command differently than it was parsed";
    let no_target =
        "Dangerous rm operation on statically-unresolvable target: command substitution output";
    #[rustfmt::skip]
    let cases = [
        ("Bash", "echo ${(M)F:#x}", Some(UNREADABLE), None, Allowed),
        ("Monitor", "echo ${(M)F:#x}", Some(UNREADABLE), None, Allowed),
        ("Bash", "rm -rf /tmp/mf/a", Some(not_ruled_out), None, Allowed),
        ("Bash", "echo ${(M)F:#x}; rm -rf /tmp/mf/a", Some(not_ruled_out), None, Refused),
        ("PowerShell", "gci /tmp | del", Some(UNREADABLE), None, Refused),
        ("Bash", "echo ${(M)F:#x} del", Some(UNREADABLE), None, Allowed),
        ("Bash", "rm -rf ~", Some("Dangerous rm operation on critical path: /Users/x"), wide, Refused),
        ("Bash", "rm -rf \"$X\"/*", Some("Dangerous rm operation on possibly-empty variable path: ${…}/*"), wide, Refused),
        ("Bash", "rm -rf /tmp", Some("Dangerous rm operation on critical path: /tmp"), None, Refused),
        ("Bash", "rm -rf .", Some("Dangerous rm operation on working directory or its ancestor: /a/b"), None, Refused),
        ("Bash", "rm -rf $(echo a)", Some(no_target), None, Refused),
        ("Monitor", "rm -rf $(echo a)", Some(no_target), None, Refused),
        ("Bash", "rm -rf ${(@)X}", Some(not_ruled_out), None, Refused),
        ("Bash", "echo ${(M)F:#x}; rm -rf $X", Some(UNREADABLE), None, Refused),
        // Wording that was not seen live.
        ("Bash", "clean", Some("Dangerous rmdir operation on critical path: /x"), None, Refused),
        ("Bash", "clean", None, wide, Refused),
        ("Bash", "rm -rf $X", Some("New wording"), None, Refused),
        ("Bash", "ls", None, None, Allowed),
        ("mcp__files__write", "rm -rf ~", Some("Dangerous rm operation"), wide, Allowed),
    ];
    let mut wrong = Vec::new();
    for (tool, command, reason, code, expected) in cases {
        let mut chat = Chat::after(&UNATTENDED).await;
        let fields = json!({
            "input": {"command": command}, "decision_reason": reason,
            "decision_reason_code": code
        });
        let answer = chat.answer_to(safety_check(tool, fields));
        if answer != expected {
            wrong.push((tool, command, answer));
        }
    }
    assert!(wrong.is_empty(), "{wrong:#?}");
}

/// After a `cd` or in a pipe, as 2.1.354 sent it.
#[tokio::test]
async fn a_chained_command_is_refused_only_when_a_dangerous_delete_is_all_that_stops_it() {
    let rm = "Dangerous rm operation on critical path: /x";
    let wide = "wide_removal";
    #[rustfmt::skip]
    let cases = [
        ("Bash", json!({"decision_reason": rm, "decision_reason_code": wide}), Refused),
        ("Bash", json!({"decision_reason": rm}), Refused),
        ("Bash", json!({"decision_reason": "Dangerous rmdir operation on critical path: /x"}), Refused),
        ("Bash", json!({"decision_reason": UNREADABLE}), Asked),
        ("Bash", json!({"decision_reason": null}), Asked),
        ("Bash", json!({"decision_reason": rm, "matched_ask_rule": {"rule_content": "rm:*"}}), Asked),
        ("Bash", json!({"decision_reason": rm, "hook_asked": true}), Asked),
        ("Bash", json!({"decision_reason": rm, "decision_reason_code": "org_ask_ceiling"}), Asked),
        ("mcp__files__write", json!({"decision_reason": rm}), Asked),
    ];
    for (tool, fields, expected) in cases {
        let mut chat = Chat::after(&UNATTENDED).await;
        let mut request = safety_check(tool, fields.clone());
        request["decision_reason_type"] = json!("subcommandResults");
        request["input"] = json!({"command": "cd /tmp && rm -rf /x"});
        assert_eq!(chat.answer_to(request), expected, "{tool} {fields}");
    }
}

#[tokio::test]
async fn an_unclear_delete_asks_the_person_in_every_other_mode() {
    let request = safety_check("Bash", json!({"input": {"command": "rm -rf $X"}}));
    let mut chat = Chat::after(&[Switch(Interactive), Report("default")]).await;
    assert_eq!(chat.answer_to(request), Asked);
}

#[tokio::test]
async fn a_shell_request_without_a_command_is_refused() {
    let mut chat = Chat::after(&UNATTENDED).await;
    let request = safety_check("Bash", json!({"input": {}}));
    assert_eq!(chat.answer_to(request), Refused);
}
