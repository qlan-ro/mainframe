use super::timing::Library;
use super::*;
use mainframe_adapter_codex::CodexAdapter;
use std::path::{Path, PathBuf};

const HOME: &str = "CODEX_HOME";
const CHILD: &str = "MF_CODEX_SEARCH_BENCH";
/// 2026-05-01T02:00:47Z, which a thread's id carries and its rollout folder is named after.
const STARTED: u64 = 1_777_600_847_000;

fn rollout(sessions: &Path, n: usize) -> (String, PathBuf) {
    let id = format!(
        "{:08x}-{:04x}-7000-8000-{n:012x}",
        STARTED >> 16,
        STARTED & 0xffff
    );
    let line = |kind: &str, payload: Value| {
        json!({"timestamp":"2026-05-01T02:00:47.000Z", "type":kind, "payload":payload}).to_string()
    };
    let mut lines = vec![line(
        "session_meta",
        json!({"id":id, "timestamp":"2026-05-01T02:00:47.000Z", "cwd":sessions,
               "originator":"mainframe", "cli_version":"0.177.0", "source":"vscode"}),
    )];
    let answer = "The cart badge updated before the last item was saved. ".repeat(12);
    for turn in 0..16 {
        let turn_id = format!("turn-{turn}");
        let prompt = format!("Check the checkout race in case {n}, step {turn}.");
        lines.push(line(
            "event_msg",
            json!({"type":"task_started", "turn_id":turn_id}),
        ));
        lines.push(line(
            "event_msg",
            json!({"type":"user_message", "message":prompt}),
        ));
        lines.push(line(
            "event_msg",
            json!({"type":"agent_message", "message":answer}),
        ));
        lines.push(line(
            "event_msg",
            json!({"type":"task_complete", "turn_id":turn_id}),
        ));
    }
    let folder = sessions.join("2026/05/01");
    std::fs::create_dir_all(&folder).unwrap();
    let path = folder.join(format!("rollout-2026-05-01T02-00-47-{id}.jsonl"));
    std::fs::write(&path, lines.join("\n") + "\n").unwrap();
    (id, path)
}

async fn measure(home: &Path) {
    let root = tempfile::tempdir().unwrap();
    let db =
        crate::Db::spawn(|| mainframe_db::DatabaseManager::open(Path::new(":memory:"))).unwrap();
    let ctx = AppCtx::test_builder(db, root.path().join("data"))
        .build()
        .unwrap();
    let ctx = Arc::new(ctx);
    let path =
        mainframe_runtime::spawn_env::ResolvedPath::from_value(std::env::var("PATH").unwrap());
    let adapter = CodexAdapter::new(ctx.core.background_tasks.clone(), path);
    ctx.core.adapter_registry.register(Arc::new(adapter));
    let (threads, paths) = (0..240).map(|n| rollout(&home.join("sessions"), n)).unzip();
    let ids = super::timing::seed_sessions(&ctx, "codex", threads, paths, 240).await;
    let library = Library::new(ctx, ids, root).await;
    for label in ["first", "repeat"] {
        library.time_search(label).await;
    }
}

#[tokio::test]
#[ignore = "release benchmark that starts the installed Codex CLI once per generated session"]
async fn time_codex_conversation_search() {
    // Codex reads its own home, so it gets an empty one in a subprocess.
    if std::env::var_os(CHILD).is_some() {
        measure(Path::new(&std::env::var_os(HOME).unwrap())).await;
        return;
    }
    let home = tempfile::tempdir().unwrap();
    let status = std::process::Command::new(std::env::current_exe().unwrap())
        .args(["time_codex_conversation_search", "--ignored", "--nocapture"])
        .env(CHILD, "1")
        .env(HOME, home.path())
        .status()
        .unwrap();
    assert!(status.success());
}
