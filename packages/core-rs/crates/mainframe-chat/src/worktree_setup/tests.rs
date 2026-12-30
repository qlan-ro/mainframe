use super::*;

struct Fixture {
    setups: WorktreeSetups,
    folder: tempfile::TempDir,
    notices: Arc<Mutex<Vec<String>>>,
    updates: Arc<Mutex<Vec<Option<WorktreeSetup>>>>,
}

impl Fixture {
    fn new() -> Self {
        let updates = Arc::new(Mutex::new(Vec::new()));
        let notices = Arc::new(Mutex::new(Vec::new()));
        let (seen, said) = (updates.clone(), notices.clone());
        let setups = WorktreeSetups::new(Arc::new(move |event| {
            if let DaemonEvent::WorktreeSetup(update) = event {
                seen.lock_recover().push(update.setup);
            }
        }));
        setups.run_with(HashMap::from([(
            "PATH".to_owned(),
            "/usr/bin:/bin".to_owned(),
        )]));
        setups.report_to(Arc::new(move |_, text| {
            said.lock_recover().push(text.to_owned());
        }));
        Self {
            setups,
            folder: tempfile::tempdir().unwrap(),
            notices,
            updates,
        }
    }

    fn begin(&self, commands: &[&str], attended: bool) {
        self.setups.begin(NewSetup {
            chat_id: "chat".to_owned(),
            worktree: self.folder.path().to_owned(),
            commands: commands.iter().map(|line| (*line).to_owned()).collect(),
            attended,
        });
    }

    async fn ready(&self) {
        let ready = self.setups.ready("chat");
        tokio::time::timeout(Duration::from_secs(20), ready)
            .await
            .expect("the message still waits");
    }

    fn waits(&self) -> bool {
        self.setups.waiting("chat").is_some()
    }

    /// The setup once it has failed.
    async fn failure(&self) -> WorktreeSetup {
        let failed = async {
            loop {
                let state = self.setups.waiting("chat");
                if let Some(state) = state.filter(|s| s.status == WorktreeSetupStatus::Failed) {
                    return state;
                }
                tokio::task::yield_now().await;
            }
        };
        tokio::time::timeout(Duration::from_secs(20), failed)
            .await
            .expect("it did not fail")
    }
}

#[tokio::test]
async fn a_message_waits_for_every_command_which_runs_in_the_worktree() {
    let f = Fixture::new();
    f.begin(&["echo one > first", "sleep 0.2; cat first > second"], true);
    assert!(f.waits());
    f.ready().await;
    let second = std::fs::read_to_string(f.folder.path().join("second")).unwrap();
    assert_eq!(second, "one\n");
    assert!(!f.waits());
    assert_eq!(f.updates.lock_recover().last(), Some(&None));
}

#[tokio::test]
async fn after_a_failure_the_message_waits_until_a_retry_works() {
    let f = Fixture::new();
    let install = "echo 'no token' >&2; test -f token || exit 3";
    f.begin(&[install, "touch after"], true);
    let failed = f.failure().await;
    assert_eq!(failed.exit_code, Some(3));
    assert_eq!(
        failed.output,
        "$ echo 'no token' >&2; test -f token || exit 3\nno token"
    );
    assert!(!f.folder.path().join("after").exists());

    std::fs::write(f.folder.path().join("token"), "").unwrap();
    f.setups.retry("chat");
    f.ready().await;
    assert!(f.folder.path().join("after").exists());
}

#[tokio::test]
async fn start_now_lets_the_message_out_and_a_later_failure_is_said() {
    let f = Fixture::new();
    f.begin(&["until test -f go; do sleep 0.05; done; exit 4"], true);
    f.setups.start_now("chat");
    f.ready().await;
    assert!(!f.waits());
    assert!(f.notices.lock_recover().is_empty());
    std::fs::write(f.folder.path().join("go"), "").unwrap();
    let said = async {
        while f.notices.lock_recover().is_empty() {
            tokio::task::yield_now().await;
        }
    };
    tokio::time::timeout(Duration::from_secs(20), said)
        .await
        .unwrap();
    assert!(f.notices.lock_recover()[0].ends_with("It ended with exit 4."));
}

#[tokio::test]
async fn with_nobody_there_a_failure_does_not_hold_the_message() {
    let f = Fixture::new();
    f.begin(&["exit 1"], false);
    f.ready().await;
    assert_eq!(f.notices.lock_recover().len(), 1);
}

#[tokio::test]
async fn a_dropped_session_stops_its_commands_and_everything_they_started() {
    let f = Fixture::new();
    f.begin(&["sh -c 'touch up; sleep 1; touch late' & wait"], true);
    while !f.folder.path().join("up").exists() {
        tokio::task::yield_now().await;
    }
    f.setups.drop_chat("chat");
    f.ready().await;
    let watched = std::time::Instant::now();
    while watched.elapsed() < Duration::from_millis(1500) {
        tokio::task::yield_now().await;
    }
    assert!(!f.folder.path().join("late").exists());
}

#[test]
fn progress_stays_on_one_line_and_only_the_end_is_kept() {
    let mut output = Output::default();
    output.command("pnpm install");
    output.push(b"Progress: resolved 1\nProgress: resolved 2\r\nPro");
    output.push(b"gress: resolved 3");
    output.push(b"\nDone");
    assert_eq!(output.text(), "$ pnpm install\nProgress: resolved 3\nDone");
    for n in 0..500 {
        output.push(format!("\nline {n}").as_bytes());
    }
    assert!(output.text().lines().count() <= 101);
    assert!(output.text().ends_with("line 499"));
}
