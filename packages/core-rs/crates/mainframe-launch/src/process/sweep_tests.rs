use super::*;
use crate::process::child_registry::ManagedChildKind;
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};

#[path = "sweep_tests_defaults.rs"]
mod defaults;

const BIN: &str = "/home/user/.mainframe/bin/bin/cloudflared";
const PNPM: &str = "/opt/homebrew/bin/pnpm";
const CWD: &str = "/Users/me/project";

fn tunnel(pid: i64, command: &str) -> ManagedChildEntry {
    ManagedChildEntry {
        pid,
        kind: ManagedChildKind::Tunnel,
        command: command.to_string(),
        args: vec![],
        cwd: None,
        group: false,
        label: format!("preview:{pid}"),
        spawned_at: 0,
    }
}

fn launch(pid: i64) -> ManagedChildEntry {
    ManagedChildEntry {
        pid,
        kind: ManagedChildKind::Launch,
        command: PNPM.to_string(),
        args: vec!["run".to_string(), "dev".to_string()],
        cwd: Some(CWD.to_string()),
        group: true,
        label: format!("proj:{pid}"),
        spawned_at: 0,
    }
}

/// In-memory registry seeded with entries; `remove` prunes them.
struct FakeRegistry {
    entries: Mutex<Vec<ManagedChildEntry>>,
}

impl ChildRegistryPort for FakeRegistry {
    fn add(&self, _entry: ManagedChildEntry) -> BoxFuture<'_, ()> {
        Box::pin(async {})
    }
    fn remove(&self, pid: i64) -> BoxFuture<'_, ()> {
        Box::pin(async move {
            self.entries.lock().unwrap().retain(|e| e.pid != pid);
        })
    }
    fn list(&self) -> BoxFuture<'_, Vec<ManagedChildEntry>> {
        Box::pin(async move { self.entries.lock().unwrap().clone() })
    }
}

/// Reports `command` once for the identity guard, then is gone: the process
/// died on SIGTERM, so the sweep never escalates.
fn dies_on_sigterm(pids: &[i64], command: String) -> ProcessQueryFn {
    let seen = Arc::new(Mutex::new(HashSet::<i64>::new()));
    let commands: Arc<HashMap<i64, String>> =
        Arc::new(pids.iter().map(|pid| (*pid, command.clone())).collect());
    Arc::new(move |pid| {
        let first = seen.lock().unwrap().insert(pid);
        let command = commands.get(&pid).cloned().filter(|_| first);
        Box::pin(async move { command })
    })
}

/// A process that keeps answering with `command`: it survives SIGTERM.
fn survives(command: String) -> ProcessQueryFn {
    Arc::new(move |_pid| {
        let command = command.clone();
        Box::pin(async move { Some(command) })
    })
}

/// The launch child answers once, then its pid belongs to an unrelated process.
fn reused_after_first_query() -> ProcessQueryFn {
    let call = Arc::new(AtomicUsize::new(0));
    Arc::new(move |_pid| {
        let first = call.fetch_add(1, Ordering::SeqCst) == 0;
        Box::pin(async move {
            Some(if first {
                format!("{PNPM} run dev")
            } else {
                "/usr/bin/postgres -D /data".to_string()
            })
        })
    })
}

struct Case {
    name: &'static str,
    entries: Vec<ManagedChildEntry>,
    command: ProcessQueryFn,
    cwd: Option<&'static str>,
    kill_fails_for: Option<i64>,
    calls: Vec<(i64, Signal, bool)>,
    result: (usize, usize, usize),
    remaining: Vec<i64>,
}

async fn run(case: Case) {
    let name = case.name;
    let registry = FakeRegistry {
        entries: Mutex::new(case.entries),
    };
    let calls = Arc::new(Mutex::new(vec![]));
    let sink = calls.clone();
    let kill_fails_for = case.kill_fails_for;
    let cwd = case.cwd;
    let deps = SweepDeps {
        process_command: case.command,
        process_cwd: Arc::new(move |_pid| Box::pin(async move { cwd.map(str::to_string) })),
        kill: Arc::new(move |pid, signal, group| {
            sink.lock().unwrap().push((pid, signal, group));
            kill_fails_for != Some(pid)
        }),
        platform: None,
        grace: Some(Duration::ZERO),
    };
    let result = sweep_stray_children(&registry, &deps).await;
    assert_eq!(*calls.lock().unwrap(), case.calls, "{name}: signals");
    let (total, reaped, skipped) = case.result;
    assert_eq!(
        result,
        SweepResult {
            total,
            reaped,
            skipped
        },
        "{name}: result"
    );
    let remaining: Vec<i64> = registry
        .entries
        .lock()
        .unwrap()
        .iter()
        .map(|e| e.pid)
        .collect();
    assert_eq!(remaining, case.remaining, "{name}: remaining records");
}

#[tokio::test]
async fn sweep_reaps_verified_orphans() {
    let pnpm = format!("{PNPM} run dev");
    let reaped = [
        (
            "tunnel by pid",
            tunnel(4242, BIN),
            dies_on_sigterm(&[4242], format!("{BIN} tunnel --url http://localhost:4173")),
            None,
            vec![(4242, Signal::Term, false)],
        ),
        (
            "launch by group",
            launch(5000),
            dies_on_sigterm(&[5000], pnpm.clone()),
            Some(CWD),
            vec![(5000, Signal::Term, true)],
        ),
        (
            "launch recorded without args",
            ManagedChildEntry {
                args: vec![],
                ..launch(5000)
            },
            dies_on_sigterm(&[5000], PNPM.to_string()),
            Some(CWD),
            vec![(5000, Signal::Term, true)],
        ),
        (
            "survivor escalates",
            launch(5000),
            survives(pnpm.clone()),
            Some(CWD),
            vec![(5000, Signal::Term, true), (5000, Signal::Kill, true)],
        ),
        (
            "pid reused during grace gets no SIGKILL",
            launch(5000),
            reused_after_first_query(),
            Some(CWD),
            vec![(5000, Signal::Term, true)],
        ),
    ];
    for (name, entry, command, cwd, calls) in reaped {
        run(Case {
            name,
            entries: vec![entry],
            command,
            cwd,
            kill_fails_for: None,
            calls,
            result: (1, 1, 0),
            remaining: vec![],
        })
        .await;
    }
}

type Unverified = (
    &'static str,
    ManagedChildEntry,
    Option<String>,
    Option<&'static str>,
);

/// Records whose live process fails the identity guard: (name, entry, live command, live cwd).
fn unverified() -> Vec<Unverified> {
    let pnpm = format!("{PNPM} run dev");
    vec![
        (
            "bare recorded name",
            tunnel(1, "cloudflared"),
            Some("cloudflared tunnel run".to_string()),
            None,
        ),
        (
            "sibling sharing the path prefix",
            tunnel(1, BIN),
            Some(format!("{BIN}-updater run")),
            None,
        ),
        (
            "pid reused by a bystander",
            launch(1),
            Some("/usr/bin/postgres -D /data".to_string()),
            Some("/var/lib/postgres"),
        ),
        (
            "argv fragment",
            launch(1),
            Some(format!("{PNPM} run dev --host")),
            Some(CWD),
        ),
        (
            "cwd no longer matches",
            launch(1),
            Some(pnpm.clone()),
            Some("/Users/me/other"),
        ),
        ("cwd unreadable", launch(1), Some(pnpm.clone()), None),
        ("pid no longer alive", launch(1), None, None),
    ]
}

#[tokio::test]
async fn sweep_never_signals_an_unverified_process_but_prunes_its_record() {
    for (name, entry, live, cwd) in unverified() {
        let command: ProcessQueryFn =
            Arc::new(move |_pid| Box::pin(std::future::ready(live.clone())));
        run(Case {
            name,
            entries: vec![entry],
            command,
            cwd,
            kill_fails_for: None,
            calls: vec![],
            result: (1, 0, 1),
            remaining: vec![],
        })
        .await;
    }
}

#[tokio::test]
async fn sweep_keeps_the_record_of_a_failed_kill_and_carries_on() {
    let pnpm = format!("{PNPM} run dev");
    run(Case {
        name: "a failed kill keeps the record",
        entries: vec![launch(5000)],
        command: survives(pnpm.clone()),
        cwd: Some(CWD),
        kill_fails_for: Some(5000),
        calls: vec![(5000, Signal::Term, true)],
        result: (1, 0, 1),
        remaining: vec![5000],
    })
    .await;
    run(Case {
        name: "a failed kill does not end the sweep",
        entries: vec![launch(1), launch(2)],
        command: dies_on_sigterm(&[1, 2], pnpm),
        cwd: Some(CWD),
        kill_fails_for: Some(1),
        calls: vec![(1, Signal::Term, true), (2, Signal::Term, true)],
        result: (2, 1, 1),
        remaining: vec![1],
    })
    .await;
}
