use super::*;
use mainframe_adapter_claude::adapter::ClaudeAdapter;
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
use std::time::Instant;

pub(super) struct Library {
    client: RouteClient,
    ids: Vec<String>,
    paths: Vec<PathBuf>,
    root: tempfile::TempDir,
}

impl Library {
    pub(super) async fn new(ctx: Arc<AppCtx>, ids: Vec<String>, root: tempfile::TempDir) -> Self {
        Self {
            client: RouteClient::start(ctx).await,
            ids,
            paths: Vec::new(),
            root,
        }
    }
}

fn row(n: usize, line: usize, role: &str, content: Value) -> Value {
    json!({
        "type": role, "uuid": format!("entry-{n}-{line}"),
        "sessionId": format!("session-{n}"), "timestamp": "2026-10-01T00:00:00Z",
        "message": {"role":role, "content":content}
    })
}

fn generate(path: &Path, n: usize, large: bool) -> u64 {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let mut out = BufWriter::new(File::create(path).unwrap());
    let log = "checkout test passed after retrying the pending request\n".repeat(if large {
        1024
    } else {
        0
    });
    let summary = "The cart badge updated before the last item was saved. ".repeat(12);
    for turn in 0..if large { 400 } else { 16 } {
        let prompt = format!("Check the checkout race in case {n}, step {turn}.");
        writeln!(out, "{}", row(n, turn * 4, "user", json!(prompt))).unwrap();
        if large {
            let call = json!([{"type":"tool_use","id":format!("tool-{turn}"),
                "name":"Bash","input":{"command":"pnpm test"}}]);
            let result = json!([{"type":"tool_result","tool_use_id":format!("tool-{turn}"),
                "content":log}]);
            writeln!(out, "{}", row(n, turn * 4 + 1, "assistant", call)).unwrap();
            writeln!(out, "{}", row(n, turn * 4 + 2, "user", result)).unwrap();
        }
        let answer = json!([{"type":"text","text":format!("Step {turn}. {summary}")}]);
        writeln!(out, "{}", row(n, turn * 4 + 3, "assistant", answer)).unwrap();
    }
    out.into_inner().unwrap().metadata().unwrap().len()
}

async fn fixture(count: usize, per_folder: usize, large: usize) -> Library {
    let root = tempfile::tempdir().unwrap();
    let db =
        crate::Db::spawn(|| mainframe_db::DatabaseManager::open(Path::new(":memory:"))).unwrap();
    let ctx = Arc::new(
        AppCtx::test_builder(db, root.path().join("data"))
            .build()
            .unwrap(),
    );
    let adapter = ClaudeAdapter::new(
        ctx.core.background_tasks.clone(),
        ctx.core.claude_workflows.clone(),
        ctx.core.resolved_path.clone(),
    )
    .with_history_cache_dir(ctx.core.data_dir.join("cache/history-sources"));
    ctx.core.adapter_registry.register(Arc::new(adapter));
    let mut paths = Vec::new();
    let mut bytes = 0;
    for n in 0..count {
        let folder = root.path().join(format!("project-{}", n / per_folder));
        let file = folder.join(format!("session-{n}.jsonl"));
        bytes += generate(&file, n, n >= count - large);
        paths.push(file);
    }
    eprintln!("{count} Claude transcripts, {per_folder} per folder, {bytes} bytes, {large} large");
    let sessions = (0..count).map(|n| format!("session-{n}")).collect();
    let ids = seed_sessions(&ctx, "claude", sessions, paths.clone(), per_folder).await;
    let library = Library::new(ctx, ids, root).await;
    Library { paths, ..library }
}

pub(super) async fn seed_sessions(
    ctx: &AppCtx,
    adapter: &'static str,
    sessions: Vec<String>,
    paths: Vec<PathBuf>,
    per_folder: usize,
) -> Vec<String> {
    ctx.core
        .db
        .call(move |db| {
            let mut ids = Vec::new();
            let mut project_id = String::new();
            for (n, (path, session)) in paths.into_iter().zip(sessions).enumerate() {
                if n % per_folder == 0 {
                    project_id = db
                        .projects
                        .create(&path.parent().unwrap().to_string_lossy(), None)?
                        .id;
                }
                let chat = db.chats.create(&NewChat {
                    adapter_id: adapter.into(),
                    ..new_chat(&project_id)
                })?;
                db.chats.update(
                    &chat.id,
                    &ChatPatch {
                        vendor_session_id: Some(session),
                        session_file_path: Some(path.to_string_lossy().into_owned()),
                        ..Default::default()
                    },
                )?;
                ids.push(chat.id);
            }
            Ok(ids)
        })
        .await
        .unwrap()
}

impl Library {
    async fn search(&self, ids: &[String], query: &str) -> Value {
        self.client
            .data(
                "POST /api/chats/search/text",
                json!({"ids":ids, "query":query}),
            )
            .await
    }

    fn check_disk(&self) {
        let cache = self.root.path().join("data/cache");
        let history = cache.join("history");
        let search = history.join("search");
        let (files, bytes) = usage(&search);
        let (_, sources) = usage(&cache.join("history-sources"));
        eprintln!("Search index {files} files, {bytes} bytes. Provider index {sources} bytes.");
        for entry in fs::read_dir(history).unwrap() {
            assert_eq!(
                entry.unwrap().path(),
                search,
                "search created a history snapshot"
            );
        }
        assert_eq!(files, self.ids.len());
        assert!(bytes > 0);
    }
}

fn usage(dir: &Path) -> (usize, u64) {
    let mut files = 0;
    let mut bytes = 0;
    for entry in fs::read_dir(dir).unwrap() {
        let metadata = entry.unwrap().metadata().unwrap();
        assert!(metadata.is_file());
        files += 1;
        bytes += metadata.len();
    }
    (files, bytes)
}

#[tokio::test]
#[ignore = "release benchmark over up to 3,000 generated Claude transcripts per case"]
async fn time_conversation_search() {
    for (count, per_folder, large) in [(3000, 30, 3), (600, 600, 0), (2000, 2000, 0)] {
        let library = fixture(count, per_folder, large).await;
        for label in ["first", "repeat"] {
            library.time_search(label).await;
        }
        library.check_disk();
        library.time_opening().await;
    }
}

impl Library {
    pub(super) async fn time_search(&self, label: &str) {
        let start = Instant::now();
        let mut slowest = Duration::ZERO;
        for (page, chunk) in self.ids.chunks(24).enumerate() {
            let request = Instant::now();
            let result = self.search(chunk, "missing phrase").await;
            assert_eq!(result["skipped"], 0);
            assert_eq!(result["hits"], json!([]));
            slowest = slowest.max(request.elapsed());
            if page == 0 {
                eprintln!("  {label} batch of 24: {:?}", request.elapsed());
            }
        }
        eprintln!(
            "  {label} full search: {:?}, slowest batch {slowest:?}",
            start.elapsed()
        );
        for n in [0, self.ids.len() - 1] {
            let result = self.search(&self.ids[n..=n], "cart badge").await;
            assert_eq!(result["hits"][0]["id"], self.ids[n]);
            assert_eq!(result["hits"][0]["role"], "assistant");
        }
    }

    /// What opening a session costs, a check of its files against the folder included.
    async fn time_opening(&self) {
        let start = Instant::now();
        for id in &self.ids[..24] {
            let history = self.client.ctx.chat.chat_manager.get_display_messages(id);
            assert!(!history.await.messages.is_empty());
        }
        eprintln!("  opening a session: {:?}", start.elapsed() / 24);
    }
}

#[tokio::test]
async fn conversation_search_refreshes_edited_files_without_writing_snapshots() {
    let library = fixture(1, 1, 0).await;
    let search = |query| library.search(&library.ids, query);
    assert_eq!(search("cart badge").await["hits"][0]["role"], "assistant");
    let edit = row(0, 0, "user", json!("Check the refund total."));
    fs::write(&library.paths[0], edit.to_string()).unwrap();
    assert_eq!(search("cart badge").await["hits"], json!([]));
    assert_eq!(search("refund total").await["hits"][0]["role"], "user");
    library.check_disk();
}

#[tokio::test]
async fn removing_a_project_deletes_the_saved_list_of_its_session_files() {
    let library = fixture(1, 1, 0).await;
    library.search(&library.ids, "cart badge").await;
    let lists = library
        .client
        .ctx
        .core
        .data_dir
        .join("cache/history-sources");
    let saved = || fs::read_dir(&lists).unwrap().count();
    assert_eq!(saved(), 1);
    let id = library.ids[0].clone();
    let project =
        move |db: &mainframe_db::DatabaseManager| Ok(db.chats.get(&id)?.unwrap().project_id);
    let project = library.client.ctx.core.db.call(project).await.unwrap();
    library
        .client
        .send(&format!("DELETE /api/projects/{project}"), "")
        .await;
    assert_eq!(saved(), 0);
}

#[tokio::test]
async fn conversation_search_drops_deleted_transcripts() {
    // Claude looks for moved files across all projects, so isolate its config in a subprocess.
    const CHILD: &str = "MF_SEARCH_TEST_HOME";
    if let Some(home) = std::env::var_os(CHILD) {
        assert_eq!(std::env::var_os("CLAUDE_CONFIG_DIR"), Some(home));
        let library = fixture(1, 1, 0).await;
        let search = || library.search(&library.ids, "cart badge");
        assert_eq!(search().await["hits"][0]["id"], library.ids[0]);
        fs::remove_file(&library.paths[0]).unwrap();
        assert_eq!(search().await["hits"], json!([]));
        return;
    }
    let config = tempfile::tempdir().unwrap();
    let status = std::process::Command::new(std::env::current_exe().unwrap())
        .arg("conversation_search_drops_deleted_transcripts")
        .env(CHILD, config.path())
        .env("CLAUDE_CONFIG_DIR", config.path())
        .status()
        .unwrap();
    assert!(status.success());
}

#[tokio::test]
async fn conversation_search_keeps_valid_matches_after_huge_and_broken_records() {
    let library = fixture(2, 2, 0).await;
    fs::write(&library.paths[0], "{broken\n").unwrap();
    let huge = row(1, 0, "user", json!("x".repeat(4 * 1024 * 1024)));
    let last = row(1, 1, "user", json!("Verify the payment receipt."));
    fs::write(&library.paths[1], format!("{huge}\n{{bad\n{last}\n")).unwrap();
    let result = library.search(&library.ids, "payment receipt").await;
    assert_eq!(result["hits"].as_array().unwrap().len(), 1);
    assert_eq!(result["hits"][0]["id"], library.ids[1]);
    assert_eq!(result["hits"][0]["role"], "user");
}
