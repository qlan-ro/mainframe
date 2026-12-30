use super::*;
use crate::chat_test_support::written_chat;
use crate::credentials::test_support::SECRET;
use mainframe_types::sync::LockExt as _;

fn git(dir: &std::path::Path, args: &[&str]) {
    let mut command = std::process::Command::new("git");
    let done = command
        .args(["-c", "user.name=T", "-c", "user.email=t@example.com"])
        .args(args)
        .current_dir(dir)
        .output()
        .unwrap();
    assert!(done.status.success(), "{args:?}");
}

#[tokio::test]
async fn a_message_comes_from_the_session_and_the_changes_and_never_holds_a_stored_value() {
    if crate::test_support::git_fixture::ran_in_git_fixture(
        module_path!(),
        "a_message_comes_from_the_session_and_the_changes_and_never_holds_a_stored_value",
    ) {
        return;
    }
    let dir = tempfile::tempdir().unwrap();
    git(dir.path(), &["init"]);
    std::fs::write(dir.path().join("total.ts"), "old\n").unwrap();
    git(dir.path(), &["add", "-A"]);
    git(dir.path(), &["commit", "-m", "fix(cart): keep the coupon"]);
    let it = written_chat(dir.path()).await;
    let route = format!("POST /api/projects/{}/git/commit-message", it.project);
    let ask = || it.client.data(&route, json!({ "chatId": it.chat }));
    let written =
        "```\nfix(checkout): show tax first\n\nIt grew late.\n\nCo-Authored-By: A <a@b.c>\n```";
    *it.writer.answer.lock_recover() = Some(written.into());

    assert_eq!(ask().await["message"], Value::Null, "nothing changed");
    std::fs::write(dir.path().join("total.ts"), format!("tax\n{SECRET}\n")).unwrap();
    assert_eq!(
        ask().await["message"],
        "fix(checkout): show tax first\n\nIt grew late."
    );
    let prompts = it.writer.prompts.lock_recover().clone();
    for part in ["fix(cart): keep the coupon", "Show the tax first", "+tax"] {
        assert!(prompts[0].contains(part), "{part}");
    }
    assert!(!prompts[0].contains(SECRET));

    *it.writer.answer.lock_recover() = Some(format!("fix: use {SECRET}"));
    assert_eq!(ask().await["message"], Value::Null);
}
