use super::*;
use mainframe_adapter_claude::adapter::ClaudeAdapter;
use std::fs::{self, File};
use std::io::{BufWriter, Write};
use std::path::{Path, PathBuf};
use std::time::Instant;

const PER_PROJECT: usize = 30;

struct Library {
    client: RouteClient,
    ids: Vec<String>,
    root: tempfile::TempDir,
}

fn transcript(root: &Path, n: usize) -> PathBuf {
    root.join(format!("project-{}", n / PER_PROJECT))
        .join(format!("session-{n}.jsonl"))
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

async fn fixture(count: usize, large: usize) -> Library {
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
        let file = transcript(root.path(), n);
        bytes += generate(&file, n, n >= count - large);
        paths.push(file);
    }
    eprintln!("{count} Claude transcripts, {bytes} bytes, {large} large sessions");
    let ids = seed_sessions(&ctx, paths).await;
    Library {
        client: RouteClient::start(ctx).await,
        ids,
        root,
    }
}

async fn seed_sessions(ctx: &AppCtx, paths: Vec<PathBuf>) -> Vec<String> {
    ctx.core
        .db
        .call(move |db| {
            let mut ids = Vec::new();
            let mut project_id = String::new();
            for (n, path) in paths.into_iter().enumerate() {
                if n % PER_PROJECT == 0 {
                    project_id = db
                        .projects
                        .create(&path.parent().unwrap().to_string_lossy(), None)?
                        .id;
                }
                let chat = db.chats.create(&new_chat(&project_id))?;
                db.chats.update(
                    &chat.id,
                    &ChatPatch {
                        vendor_session_id: Some(format!("session-{n}")),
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
        let (files, bytes) = if search.exists() {
            usage(&search)
        } else {
            (0, 0)
        };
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
#[ignore = "release benchmark over 3,000 generated Claude transcripts"]
async fn time_conversation_search() {
    let library = fixture(3000, 3).await;
    for label in ["first", "repeat"] {
        let start = Instant::now();
        for (page, chunk) in library.ids.chunks(24).enumerate() {
            let result = library.search(chunk, "missing phrase").await;
            assert_eq!(result["skipped"], 0);
            assert_eq!(result["hits"], json!([]));
            if page == 0 {
                eprintln!("{label} first batch {:?}", start.elapsed());
            }
        }
        eprintln!("{label} full scan {:?}", start.elapsed());
        for n in [0, 2999] {
            let result = library.search(&library.ids[n..=n], "cart badge").await;
            assert_eq!(result["hits"][0]["id"], library.ids[n]);
            assert_eq!(result["hits"][0]["role"], "assistant");
        }
    }
    library.check_disk();
}

#[tokio::test]
async fn conversation_search_refreshes_edited_files_without_writing_snapshots() {
    let library = fixture(1, 0).await;
    let search = |query| library.search(&library.ids, query);
    assert_eq!(search("cart badge").await["hits"][0]["role"], "assistant");
    let edit = row(0, 0, "user", json!("Check the refund total."));
    fs::write(transcript(library.root.path(), 0), edit.to_string()).unwrap();
    assert_eq!(search("cart badge").await["hits"], json!([]));
    assert_eq!(search("refund total").await["hits"][0]["role"], "user");
    library.check_disk();
}

#[tokio::test]
async fn conversation_search_drops_deleted_transcripts() {
    // Claude looks for moved files across all projects, so isolate its config in a subprocess.
    const CHILD: &str = "MF_SEARCH_TEST_HOME";
    if let Some(home) = std::env::var_os(CHILD) {
        assert_eq!(std::env::var_os("CLAUDE_CONFIG_DIR"), Some(home));
        let library = fixture(1, 0).await;
        let search = || library.search(&library.ids, "cart badge");
        assert_eq!(search().await["hits"][0]["id"], library.ids[0]);
        fs::remove_file(transcript(library.root.path(), 0)).unwrap();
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
    let library = fixture(2, 0).await;
    let root = library.root.path();
    fs::write(transcript(root, 0), "{broken\n").unwrap();
    let huge = row(1, 0, "user", json!("x".repeat(4 * 1024 * 1024)));
    let last = row(1, 1, "user", json!("Verify the payment receipt."));
    fs::write(transcript(root, 1), format!("{huge}\n{{bad\n{last}\n")).unwrap();
    let result = library.search(&library.ids, "payment receipt").await;
    assert_eq!(result["hits"].as_array().unwrap().len(), 1);
    assert_eq!(result["hits"][0]["id"], library.ids[1]);
    assert_eq!(result["hits"][0]["role"], "user");
}

#[tokio::test]
async fn conversation_search_returns_the_last_visible_match_and_elapsed_time() {
    let rows: Vec<ChatMessage> = serde_json::from_value(json!([
        {"id":"a","chatId":"chat","type":"user","timestamp":"now",
         "content":[{"type":"text","text":"first attempt"}]},
        {"id":"b","chatId":"chat","type":"assistant","timestamp":"now",
         "content":[{"type":"text","text":"Last Attempt"}]}
    ]))
    .unwrap();
    let (client, id) = tool_client(StubAdapter::paged("claude", vec![rows])).await;
    let route = "POST /api/chats/search/text";
    let query = json!({"ids":[id, "missing"], "query":"ATTEMPT"});
    let answer = client.data(route, query).await;
    assert_eq!(
        answer["hits"],
        json!([{"id":id,"snippet":"Last Attempt","role":"assistant"}])
    );
    assert!(answer["elapsedMs"].is_u64());
    assert_eq!(answer["skipped"], 0);
}
