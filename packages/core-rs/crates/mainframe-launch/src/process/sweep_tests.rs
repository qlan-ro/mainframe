use super::*;
use crate::process::child_registry::ManagedChildKind;
use mainframe_runtime::process::identity::{
    InspectionError, ProcessIdentity, ProcessInfo, StartTime,
};
use mainframe_types::BoxFuture;
use std::collections::HashSet;
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};

#[path = "sweep_tests_defaults.rs"]
mod defaults;

const STARTED: StartTime = StartTime(1_700_000_000, 42);
const LATER: StartTime = StartTime(1_700_000_900, 7);

fn tunnel(pid: i64) -> ManagedChildEntry {
    ManagedChildEntry {
        pid,
        kind: ManagedChildKind::Tunnel,
        command: "/home/user/.mainframe/bin/bin/cloudflared".to_string(),
        started: STARTED,
        group: false,
        label: format!("preview:{pid}"),
        spawned_at: 0,
        folder: None,
    }
}

fn launch(pid: i64) -> ManagedChildEntry {
    ManagedChildEntry {
        pid,
        kind: ManagedChildKind::Launch,
        command: "/opt/homebrew/bin/pnpm".to_string(),
        started: STARTED,
        group: true,
        label: format!("proj:{pid}"),
        spawned_at: 0,
        folder: None,
    }
}

fn running(pid: u32, started: StartTime) -> Inspection {
    Ok(Some(ProcessInfo {
        identity: ProcessIdentity { pid, started },
        parent: 1,
    }))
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

/// Each pid answers once with the recorded start time, then is gone: the
/// leader died on SIGTERM.
fn dies_on_sigterm() -> InspectFn {
    let seen = Arc::new(Mutex::new(HashSet::<u32>::new()));
    Arc::new(move |pid| {
        if seen.lock().unwrap().insert(pid) {
            running(pid, STARTED)
        } else {
            Ok(None)
        }
    })
}

/// A process that keeps its recorded start time: it survives SIGTERM.
fn survives() -> InspectFn {
    Arc::new(|pid| running(pid, STARTED))
}

/// The child answers once, then its pid belongs to a later process.
fn reused_after_first_query() -> InspectFn {
    let call = Arc::new(AtomicUsize::new(0));
    Arc::new(move |pid| {
        let first = call.fetch_add(1, Ordering::SeqCst) == 0;
        running(pid, if first { STARTED } else { LATER })
    })
}

struct Case {
    name: &'static str,
    entries: Vec<ManagedChildEntry>,
    inspect: InspectFn,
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
    let deps = SweepDeps {
        inspect: case.inspect,
        has_orphans: Arc::new(|_| Box::pin(async { false })),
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
    let reaped = [
        (
            "tunnel dies on SIGTERM",
            tunnel(4242),
            dies_on_sigterm(),
            vec![(4242, Signal::Term, false)],
        ),
        (
            "group outlives a leader that died on SIGTERM",
            launch(5000),
            dies_on_sigterm(),
            vec![(5000, Signal::Term, true), (5000, Signal::Kill, true)],
        ),
        (
            "surviving tunnel escalates",
            tunnel(4242),
            survives(),
            vec![(4242, Signal::Term, false), (4242, Signal::Kill, false)],
        ),
        (
            "surviving group escalates",
            launch(5000),
            survives(),
            vec![(5000, Signal::Term, true), (5000, Signal::Kill, true)],
        ),
        (
            "pid reused during grace gets no SIGKILL",
            launch(5000),
            reused_after_first_query(),
            vec![(5000, Signal::Term, true)],
        ),
    ];
    for (name, entry, inspect, calls) in reaped {
        run(Case {
            name,
            entries: vec![entry],
            inspect,
            kill_fails_for: None,
            calls,
            result: (1, 1, 0),
            remaining: vec![],
        })
        .await;
    }
}

#[tokio::test]
async fn sweep_never_signals_an_unverified_process_but_prunes_its_record() {
    let unverified: [(&str, Inspection); 3] = [
        ("pid reused by a later process", running(1, LATER)),
        ("start time unreadable", Err(InspectionError)),
        ("pid no longer alive", Ok(None)),
    ];
    for (name, live) in unverified {
        for entry in [tunnel(1), launch(1)] {
            run(Case {
                name,
                entries: vec![entry],
                inspect: Arc::new(move |_pid| live),
                kill_fails_for: None,
                calls: vec![],
                result: (1, 0, 1),
                remaining: vec![],
            })
            .await;
        }
    }
}

#[tokio::test]
async fn sweep_keeps_the_record_of_a_failed_kill_and_carries_on() {
    run(Case {
        name: "a failed kill keeps the record",
        entries: vec![launch(5000)],
        inspect: survives(),
        kill_fails_for: Some(5000),
        calls: vec![(5000, Signal::Term, true)],
        result: (1, 0, 1),
        remaining: vec![5000],
    })
    .await;
    run(Case {
        name: "a failed kill does not end the sweep",
        entries: vec![tunnel(1), tunnel(2)],
        inspect: dies_on_sigterm(),
        kill_fails_for: Some(1),
        calls: vec![(1, Signal::Term, false), (2, Signal::Term, false)],
        result: (2, 1, 1),
        remaining: vec![1],
    })
    .await;
}
