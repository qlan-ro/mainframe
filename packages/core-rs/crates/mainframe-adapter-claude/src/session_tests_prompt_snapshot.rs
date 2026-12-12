use super::*;
use crate::adapter::ClaudeAdapter;
use crate::fork::ResumeTarget;
use mainframe_adapter_api::Adapter;
use mainframe_orchestration::ORCHESTRATION_SYSTEM_PROMPT;
use mainframe_runtime::test_support::{poll_until, write_shell_script};
use mainframe_types::orchestration::{OrchestrationMcpLaunch, SecretToken};

struct Fixture {
    dir: tempfile::TempDir,
    adapter: ClaudeAdapter,
}

impl Fixture {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        write_shell_script(
            &dir.path().join("stub"),
            r#"
if [ "$1" = --version ]; then echo 2.1.346; exit; fi
printf '%s\0' "$@" > argv
id=original
while [ "$#" -gt 0 ]; do
    if [ "$1" = --resume ]; then id=$2; break; fi
    shift
done
printf '{"type":"system","subtype":"init","session_id":"%s"}\n' "$id"
"#,
        )
        .unwrap();
        Self {
            dir,
            adapter: ClaudeAdapter::default(),
        }
    }

    async fn launch(&self, id: Option<&str>, mut options: SessionSpawnOptions) -> Vec<String> {
        let path = self.dir.path();
        options.executable_path = Some(path.join("stub").to_str().unwrap().into());
        options.model = Some("opus".into());
        let session = self.adapter.create_session(SessionOptions {
            codex_home: None,
            project_path: path.to_str().unwrap().into(),
            chat_id: id.map(str::to_owned),
            mainframe_chat_id: "chat".into(),
            session_file_path: None,
            fork_source: None,
        });
        session.spawn(Some(options), None).await.unwrap();
        poll_until(
            Duration::from_secs(5),
            Duration::from_millis(5),
            async || !session.is_spawned(),
        )
        .await
        .unwrap();
        std::fs::read_to_string(path.join("argv"))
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
    let fixture = Fixture::new();
    let mut both = spawn_opts(None);
    both.system_prompt = Some("enabled".into());
    both.orchestration_mcp = Some(OrchestrationMcpLaunch {
        url: "http://127.0.0.1:12345/mcp".into(),
        token: SecretToken::new("fixture".into()),
    });
    let combined = format!("{MAINFRAME_SYSTEM_PROMPT_APPEND}\n\n{ORCHESTRATION_SYSTEM_PROMPT}");
    let fresh = fixture.launch(None, both.clone()).await;
    assert!(values(&fresh, "--system-prompt-snapshot").is_empty());
    let mut tools = both.clone();
    tools.system_prompt = None;
    let mut mainframe = both.clone();
    mainframe.orchestration_mcp = None;
    let neither = spawn_opts(None);
    let original = Some(combined.as_str());
    let orchestration = Some(ORCHESTRATION_SYSTEM_PROMPT);
    let ask = Some(MAINFRAME_SYSTEM_PROMPT_APPEND);
    for (name, options, prompt, bypass) in [
        ("unchanged", both.clone(), original, false),
        ("tools only", tools.clone(), orchestration, true),
        ("tools again", tools, orchestration, true),
        ("mainframe only", mainframe, ask, true),
        ("removed", neither.clone(), None, true),
        ("still removed", neither, None, true),
        ("restored", both, original, false),
    ] {
        let args = fixture.launch(Some("original"), options).await;
        assert_eq!(values(&args, "--resume"), ["original"], "{name}");
        assert_eq!(mode_arg(&args), "default", "{name}");
        assert_eq!(
            values(&args, "--append-system-prompt"),
            prompt.as_slice(),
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
    let fixture = Fixture::new();
    fixture.launch(None, spawn_opts(None)).await;
    for id in ["imported", "imported", "original"] {
        let args = fixture.launch(Some(id), spawn_opts(None)).await;
        let expected = (id == "imported").then_some("off");
        assert_eq!(
            values(&args, "--system-prompt-snapshot"),
            expected.as_slice(),
            "{id}"
        );
    }
}

#[test]
fn only_a_persistent_fork_resumes_with_the_snapshot_disabled() {
    let fork = ResumeTarget::Fork("/snap/parent.jsonl".into());
    let mut options = spawn_opts(None);
    let (args, _) = build_args(&options, &fork, false);
    assert_eq!(values(&args, "--system-prompt-snapshot"), ["off"]);
    options.no_persistence = Some(true);
    let (args, _) = build_args(&options, &fork, false);
    assert!(values(&args, "--system-prompt-snapshot").is_empty());
}
