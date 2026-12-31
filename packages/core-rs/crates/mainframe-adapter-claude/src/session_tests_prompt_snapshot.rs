use super::*;
use crate::adapter::ClaudeAdapter;
use crate::fork::ResumeTarget::{self, Fork, Fresh, Own};
use mainframe_adapter_api::Adapter;
use mainframe_runtime::test_support::{poll_until, write_shell_script};
use mainframe_types::orchestration::{OrchestrationMcpLaunch, SecretToken};

const ORCHESTRATION_PROMPT: &str = "How to delegate.";

struct Fixture {
    dir: tempfile::TempDir,
    adapter: ClaudeAdapter,
}

impl Fixture {
    fn new(version: &str) -> Self {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join("claude.version"), version).unwrap();
        write_shell_script(
            &dir.path().join("claude"),
            r#"
if [ "$1" = --version ]; then cat "$0.version"; exit; fi
printf '%s\0' "$@" > "$0.argv"
id=original
while [ "$#" -gt 0 ]; do
    if [ "$1" = --resume ]; then id=$2; break; fi
    shift
done
printf '{"type":"system","subtype":"init","session_id":"%s"}\n' "$id"
"#,
        )
        .unwrap();
        let adapter = ClaudeAdapter::new(
            Arc::new(BackgroundTaskTracker::new()),
            Arc::new(ClaudeWorkflowStore::new()),
            ResolvedPath::from_value(format!("{}:/usr/bin:/bin", dir.path().display())),
        );
        Self { dir, adapter }
    }

    async fn launch(&self, target: ResumeTarget, mut options: SessionSpawnOptions) -> Vec<String> {
        options.executable_path = Some(self.dir.path().join("claude").to_str().unwrap().into());
        self.spawn(target, options).await
    }

    async fn spawn(&self, target: ResumeTarget, mut options: SessionSpawnOptions) -> Vec<String> {
        let path = self.dir.path();
        options.model = Some("opus".into());
        let (chat_id, fork_source) = match target {
            Fresh => (None, None),
            Own(id) => (Some(id), None),
            Fork(path) => (
                None,
                Some(mainframe_types::adapter::ForkSource {
                    source_session_id: "parent".into(),
                    resume_path: Some(path),
                    last_turn_id: None,
                }),
            ),
        };
        let session = self.adapter.create_session(SessionOptions {
            codex_home: None,
            project_path: path.to_str().unwrap().into(),
            chat_id,
            mainframe_chat_id: "chat".into(),
            session_file_path: None,
            fork_source,
        });
        session.spawn(Some(options), None).await.unwrap();
        poll_until(
            Duration::from_secs(5),
            Duration::from_millis(5),
            async || !session.is_spawned(),
        )
        .await
        .unwrap();
        std::fs::read_to_string(path.join("claude.argv"))
            .unwrap()
            .split_terminator('\0')
            .map(str::to_owned)
            .collect()
    }
}

fn values<'a>(args: &'a [String], flag: &str) -> Vec<&'a str> {
    args.windows(2)
        .filter(|pair| pair[0] == flag)
        .map(|pair| pair[1].as_str())
        .collect()
}

#[tokio::test]
async fn repeated_resumes_compare_with_the_original_prompt_snapshot() {
    let fixture = Fixture::new("2.1.346");
    let mut both = spawn_opts(None);
    both.system_prompt = Some("enabled".into());
    both.orchestration_mcp = Some(OrchestrationMcpLaunch {
        url: "http://127.0.0.1:12345/mcp".into(),
        token: SecretToken::new("fixture".into()),
        system_prompt: ORCHESTRATION_PROMPT.into(),
        only_these_tools: false,
    });
    let with = |parts: &[&str]| [parts, &[FILE_LINKS_PROMPT]].concat().join("\n\n");
    let fresh = fixture.launch(Fresh, both.clone()).await;
    assert!(values(&fresh, "--system-prompt-snapshot").is_empty());
    let mut tools = both.clone();
    tools.system_prompt = None;
    let mut mainframe = both.clone();
    mainframe.orchestration_mcp = None;
    let neither = spawn_opts(None);
    let original = with(&[MAINFRAME_SYSTEM_PROMPT_APPEND, ORCHESTRATION_PROMPT]);
    let orchestration = with(&[ORCHESTRATION_PROMPT]);
    let ask = with(&[MAINFRAME_SYSTEM_PROMPT_APPEND]);
    let files = with(&[]);
    for (name, options, prompt, bypass) in [
        ("unchanged", both.clone(), &original, false),
        ("tools only", tools.clone(), &orchestration, true),
        ("tools again", tools, &orchestration, true),
        ("mainframe only", mainframe, &ask, true),
        ("removed", neither.clone(), &files, true),
        ("still removed", neither, &files, true),
        ("restored", both, &original, false),
    ] {
        let args = fixture.launch(Own("original".into()), options).await;
        assert_eq!(values(&args, "--resume"), ["original"], "{name}");
        assert_eq!(mode_arg(&args), "default", "{name}");
        assert_eq!(
            values(&args, "--append-system-prompt"),
            [prompt.as_str()],
            "{name}"
        );
        assert_eq!(
            values(&args, "--system-prompt-snapshot"),
            bypass.then_some("off").as_slice(),
            "{name}"
        );
    }
}

#[tokio::test]
async fn an_unknown_snapshot_stays_unknown_even_when_resuming_without_additions() {
    let fixture = Fixture::new("2.1.346");
    fixture.launch(Fresh, spawn_opts(None)).await;
    for id in ["imported", "imported", "original"] {
        let args = fixture.launch(Own(id.into()), spawn_opts(None)).await;
        let expected = (id == "imported").then_some("off");
        assert_eq!(
            values(&args, "--system-prompt-snapshot"),
            expected.as_slice(),
            "{id}"
        );
    }
}

#[tokio::test]
async fn snapshot_opt_out_requires_cli_support_on_resume_and_fork() {
    for (version, partial, bypass) in [
        ("2.1.266", true, false),
        ("2.1.267 (Claude Code)", true, true),
        ("unknown", false, false),
    ] {
        let fixture = Fixture::new(version);
        for target in [Own("imported".into()), Fork("parent.jsonl".into())] {
            let args = fixture.launch(target, spawn_opts(None)).await;
            assert_eq!(values(&args, "--resume").len(), 1, "{version}");
            assert_eq!(
                args.iter().any(|a| a == "--include-partial-messages"),
                partial,
                "{version}"
            );
            assert_eq!(
                values(&args, "--system-prompt-snapshot"),
                bypass.then_some("off").as_slice(),
                "{version}"
            );
        }
    }
}

#[tokio::test]
async fn temporary_forks_keep_the_default_snapshot_behavior() {
    let mut options = spawn_opts(None);
    options.no_persistence = Some(true);
    let args = Fixture::new("2.1.346")
        .launch(Fork("parent.jsonl".into()), options)
        .await;
    assert!(values(&args, "--system-prompt-snapshot").is_empty());
}

#[tokio::test]
async fn catalog_refresh_picks_up_an_in_place_cli_upgrade() {
    // Isolate the process-wide proxy config so refresh cannot discover a live proxy.
    if std::env::var_os("MAINFRAME_TEST_CLAUDE_UPGRADE").is_none() {
        let home = tempfile::tempdir().unwrap();
        let status = std::process::Command::new(std::env::current_exe().unwrap())
            .arg("catalog_refresh_picks_up_an_in_place_cli_upgrade")
            .env("HOME", home.path())
            .env("MAINFRAME_TEST_CLAUDE_UPGRADE", "1")
            .env("MAINFRAME_CLIPROXY_CONFIG", "/dev/null")
            .status()
            .unwrap();
        assert!(status.success());
        return;
    }
    let fixture = Fixture::new("2.1.266");
    let path = fixture.dir.path();
    let exe = path.join("claude").to_str().unwrap().to_owned();
    for upgraded in [false, true] {
        if upgraded {
            std::fs::write(path.join("claude.version"), "2.1.267").unwrap();
            fixture
                .adapter
                .refresh_catalog(Some(exe.clone()))
                .await
                .unwrap();
        }
        for executable in [Some(exe.clone()), None] {
            let mut options = spawn_opts(None);
            options.executable_path = executable.clone();
            let args = fixture.spawn(Own("imported".into()), options).await;
            assert_eq!(
                values(&args, "--system-prompt-snapshot"),
                upgraded.then_some("off").as_slice(),
                "upgraded={upgraded}, executable={executable:?}"
            );
        }
    }
}
