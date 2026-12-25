use mainframe_adapter_claude::adapter::ClaudeAdapter;
use mainframe_adapter_codex::CodexAdapter;
use mainframe_types::settings::ExecutionMode::{self, AcceptEdits, Auto, Default, Yolo};

use super::*;

#[tokio::test]
async fn a_step_set_to_auto_runs_as_interactive_on_a_provider_without_it() {
    let ctx = crate::AppCtx::test_ctx();
    let registry = &ctx.core.adapter_registry;
    registry.register(Arc::new(ClaudeAdapter::default()));
    registry.register(Arc::new(CodexAdapter::default()));
    let project = ctx.core.db.call(|db| db.projects.create("/project", None));
    let project = project.await.unwrap().id;
    let port = ChatManagerPort::new(ctx.chat.chat_manager.clone(), registry.clone());
    let cases: [(&str, Option<&str>, &str, ExecutionMode); 6] = [
        ("codex", Some("auto"), "yolo", Default),
        ("codex", None, "auto", Default),
        ("codex", None, "acceptEdits", AcceptEdits),
        ("codex", Some("yolo"), "auto", Yolo),
        ("claude", Some("auto"), "default", Auto),
        ("claude", None, "auto", Auto),
    ];
    for (adapter, step, saved, expected) in cases {
        let case = format!("{adapter}, step: {step:?}, saved default: {saved}");
        let key = format!("{adapter}.defaultMode");
        let set = ctx
            .core
            .db
            .call(move |db| db.settings.set("provider", &key, saved));
        set.await.unwrap();

        let id = port
            .create_chat(&project, adapter, None, step, None, "run-1")
            .await
            .unwrap();

        let live = ctx.chat.chat_manager.get_chat(&id).unwrap();
        assert_eq!(live.permission_mode, Some(expected), "{case}");
        let stored = crate::worktree_base_tests::stored_chat(&ctx, &id).await;
        assert_eq!(stored.permission_mode, Some(expected), "{case}, stored");
    }
}
