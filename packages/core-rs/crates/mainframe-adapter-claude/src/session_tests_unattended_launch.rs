//! Which running versions of the CLI Mainframe answers for.

use super::*;

#[tokio::test]
async fn a_launched_chat_allows_a_safety_check_only_on_a_version_that_reports_the_persons_asks() {
    const SCRIPT: &str = "[ \"$1\" = --version ] && exec cat \"$0.version\"\nexec sleep 30";
    for (installed, running, plan, allowed) in [
        ("2.1.345", json!("2.1.345"), false, true),
        ("2.1.345", json!("2.1.345"), true, false),
        ("2.1.345", json!("2.1.344"), false, false),
        ("2.1.344", json!("2.1.345"), false, true),
        ("2.1.345", json!("unreadable"), false, false),
        ("2.1.345", Value::Null, false, false),
    ] {
        let dir = tempfile::tempdir().unwrap();
        let cli = dir.path().join("claude");
        std::fs::write(dir.path().join("claude.version"), installed).unwrap();
        mainframe_runtime::test_support::write_shell_script(&cli, SCRIPT).unwrap();
        let session = session_in(dir.path().to_str().unwrap());
        let mut options = spawn_opts(Some(Yolo));
        options.plan_mode = Some(plan);
        options.executable_path = Some(cli.to_str().unwrap().into());
        session.spawn(options, None).await.unwrap();
        let (tx, stdin) = StdinTx::channel(1);
        session.set_stdin_for_test(Some(tx));
        let sink = RecordingSink::default();
        let mut chat = Chat {
            session,
            stdin,
            sink,
        };
        let mode = if plan { "plan" } else { "bypassPermissions" };
        chat.feed(json!({
            "type": "system", "subtype": "init", "permissionMode": mode,
            "claude_code_version": running
        }));
        let request = safety_check("Bash", json!({}));
        assert_eq!(
            chat.allows(request),
            allowed,
            "{installed}, {running}, plan: {plan}"
        );
        chat.session.kill().await.unwrap();
    }
}
