use super::*;
use crate::process::LsofError;
use crate::process::fake::{FakeProcess, FakeProcesses};
use crate::tracker::TaskSeed;
use mainframe_types::background_task::{BackgroundTaskToolName, BackgroundWorkKind};
use mainframe_types::time::now_ms;
use std::sync::atomic::{AtomicI64, AtomicUsize, Ordering};

const FILE: &str = "/p/t1.out";
const WRITER: u32 = 555;

fn seed(id: &str, kind: BackgroundWorkKind) -> TaskSeed {
    TaskSeed {
        id: id.to_string(),
        kind,
        tool_name: BackgroundTaskToolName::Bash,
        tool_use_id: "u".to_string(),
        command: "x".to_string(),
        description: String::new(),
        workflow_name: None,
    }
}

fn start(tracker: &BackgroundTaskTracker, id: &str, kind: BackgroundWorkKind) -> i64 {
    let path = format!("/p/{id}.out");
    tracker.start("c1", seed(id, kind), path).started_at
}

/// One running shell task `t1`, its process table and a sweeper for it.
struct Fixture {
    processes: Arc<FakeProcesses>,
    tracker: Arc<BackgroundTaskTracker>,
    probes: Probes,
    started_at: i64,
}

impl Fixture {
    fn new(processes: Arc<FakeProcesses>) -> Self {
        let tracker = BackgroundTaskTracker::with_processes(processes.clone());
        let started_at = start(&tracker, "t1", BackgroundWorkKind::Bash);
        Self {
            processes,
            tracker: Arc::new(tracker),
            probes: Probes::new(),
            started_at,
        }
    }

    async fn sweep_at(&mut self, age_ms: i64, woke: bool) {
        let now = self.started_at + age_ms;
        run_liveness_sweep(&self.tracker, &mut self.probes, now, woke).await;
    }

    fn status(&self) -> BackgroundTaskStatus {
        self.tracker.get("c1", "t1").unwrap().status
    }
}

#[tokio::test]
async fn a_task_stops_after_two_empty_probes_in_a_row() {
    let mut fixture = Fixture::new(FakeProcesses::new([]));
    fixture.sweep_at(20_000, false).await;
    assert_eq!(fixture.status(), BackgroundTaskStatus::Running);

    let writer = FakeProcess::new().writes(FILE);
    fixture.processes.table().insert(WRITER, writer);
    fixture.sweep_at(25_000, false).await;
    fixture.processes.exit(WRITER);
    fixture.sweep_at(30_000, false).await;
    assert_eq!(fixture.status(), BackgroundTaskStatus::Running);

    fixture.sweep_at(35_000, false).await;
    let task = fixture.tracker.get("c1", "t1").unwrap();
    assert_eq!(task.status, BackgroundTaskStatus::Stopped);
    let summary = task.summary.as_deref();
    assert_eq!(summary, Some("process gone (liveness sweep)"));
}

#[tokio::test]
async fn one_empty_probe_is_enough_after_a_wake() {
    let mut fixture = Fixture::new(FakeProcesses::new([]));
    fixture.sweep_at(20_000, true).await;
    assert_eq!(fixture.status(), BackgroundTaskStatus::Stopped);
}

#[tokio::test]
async fn a_probe_without_an_answer_never_stops_a_task() {
    let failing = FakeProcesses::new([]);
    failing.fail_probes_from(0, LsofError::NotInstalled);
    let missing_file = FakeProcesses::new([]);
    missing_file.remove_file(FILE);
    for processes in [failing, missing_file] {
        let mut fixture = Fixture::new(processes);
        for age in [20_000, 25_000, 30_000] {
            fixture.sweep_at(age, true).await;
        }
        assert_eq!(fixture.processes.probes().len(), 3);
        assert_eq!(fixture.status(), BackgroundTaskStatus::Running);
    }
}

#[tokio::test]
async fn a_task_that_changed_files_during_the_probe_is_left_running() {
    let mut fixture = Fixture::new(FakeProcesses::new([]));
    let tracker = fixture.tracker.clone();
    fixture.processes.on_probe(move |_, _| {
        tracker.start(
            "c1",
            seed("t1", BackgroundWorkKind::Bash),
            "/p/new.out".to_string(),
        );
    });
    fixture.sweep_at(20_000, true).await;
    assert_eq!(fixture.status(), BackgroundTaskStatus::Running);
    // The old file's empty probe does not count against the new one.
    fixture.sweep_at(25_000, false).await;
    assert_eq!(fixture.status(), BackgroundTaskStatus::Running);
}

#[tokio::test]
async fn a_server_shows_its_port_while_it_listens() {
    let shell = FakeProcess::new().writes(FILE);
    let mut fixture = Fixture::new(FakeProcesses::new([(WRITER, shell)]));
    let mut events = fixture.tracker.subscribe();
    let port = |fixture: &Fixture| fixture.tracker.get("c1", "t1").unwrap().port;
    fixture.sweep_at(20_000, false).await;
    assert_eq!(port(&fixture), None);

    let server = FakeProcess::new().child_of(WRITER).listens(4173);
    fixture.processes.table().insert(600, server);
    fixture.sweep_at(25_000, false).await;
    fixture.sweep_at(30_000, false).await;
    assert_eq!(port(&fixture), Some(4173));
    assert!(events.try_recv().is_ok(), "clients hear of the port");
    assert!(events.try_recv().is_err(), "once");

    fixture.processes.exit(600);
    fixture.sweep_at(35_000, false).await;
    assert_eq!(port(&fixture), None);
    assert_eq!(fixture.status(), BackgroundTaskStatus::Running);
}

#[tokio::test]
async fn every_due_shell_task_shares_one_probe() {
    let mut fixture = Fixture::new(FakeProcesses::new([]));
    for id in ["t2", "t3", "t4"] {
        start(&fixture.tracker, id, BackgroundWorkKind::Bash);
    }
    start(&fixture.tracker, "agent", BackgroundWorkKind::Agent);
    fixture.sweep_at(20_000, false).await;
    let mut probes = fixture.processes.probes();
    assert_eq!(probes.len(), 1);
    probes[0].sort_unstable();
    assert_eq!(probes[0], [FILE, "/p/t2.out", "/p/t3.out", "/p/t4.out"]);
}

#[tokio::test]
async fn probes_wait_for_the_grace_period_and_back_off_with_age() {
    let writer = FakeProcess::new().writes(FILE);
    let mut fixture = Fixture::new(FakeProcesses::new([(WRITER, writer)]));
    for (age, woke, probes) in [
        (9_999, true, 0),
        (10_000, false, 1),
        (59_999, false, 2),
        (65_000, false, 2),
        (65_000, true, 3),
        (94_999, false, 3),
        (95_000, false, 4),
    ] {
        fixture.sweep_at(age, woke).await;
        assert_eq!(fixture.processes.probes().len(), probes, "age {age}");
    }
}

#[test]
fn a_wake_is_a_gap_of_more_than_two_periods() {
    let period = Duration::from_secs(60);
    assert!(!is_wake(120_000, period));
    assert!(is_wake(120_001, period));
}

/// A clock that moves only when told to, so a scheduler test controls age.
fn fixed_clock(now: i64) -> (Arc<AtomicI64>, impl Fn() -> i64 + Send + 'static) {
    let clock = Arc::new(AtomicI64::new(now));
    let read = clock.clone();
    (clock, move || read.load(Ordering::SeqCst))
}

async fn advance(period: Duration) {
    tokio::time::advance(period).await;
    for _ in 0..4 {
        tokio::task::yield_now().await;
    }
}

#[tokio::test(start_paused = true)]
async fn the_scheduler_ticks_until_its_handle_is_stopped_or_dropped() {
    for stop in [
        (|handle| handle.stop()) as fn(&LivenessSchedulerHandle),
        |_| {},
    ] {
        let writer = FakeProcess::new().writes(FILE);
        let fixture = Fixture::new(FakeProcesses::new([(WRITER, writer)]));
        let (_clock, read) = fixed_clock(fixture.started_at + 20_000);
        let handle = start_liveness_scheduler_with_clock(fixture.tracker.clone(), TICK, read);
        tokio::task::yield_now().await;
        advance(TICK).await;
        advance(TICK).await;
        assert_eq!(fixture.processes.probes().len(), 2);

        stop(&handle);
        drop(handle);
        advance(TICK * 3).await;
        assert_eq!(fixture.processes.probes().len(), 2);
    }
}

#[tokio::test(start_paused = true)]
async fn the_scheduler_sleeps_until_a_shell_task_runs() {
    let tracker = Arc::new(BackgroundTaskTracker::with_processes(
        FakeProcesses::new([]),
    ));
    let reads = Arc::new(AtomicUsize::new(0));
    let counted = reads.clone();
    let clock = move || {
        counted.fetch_add(1, Ordering::SeqCst);
        now_ms()
    };
    let _handle = start_liveness_scheduler_with_clock(tracker.clone(), TICK, clock);
    tokio::task::yield_now().await;
    advance(TICK * 3).await;
    assert_eq!(reads.load(Ordering::SeqCst), 0);

    start(&tracker, "t1", BackgroundWorkKind::Bash);
    advance(TICK).await;
    advance(TICK).await;
    assert!(reads.load(Ordering::SeqCst) > 0);
}

#[tokio::test(start_paused = true)]
async fn a_slow_sweep_is_not_mistaken_for_a_wake() {
    let fixture = Fixture::new(FakeProcesses::new([]));
    let (clock, read) = fixed_clock(fixture.started_at + 20_000);
    fixture.processes.on_probe(move |_, _| {
        clock.fetch_add(3_600_000, Ordering::SeqCst);
    });
    let _handle = start_liveness_scheduler_with_clock(fixture.tracker.clone(), TICK, read);
    tokio::task::yield_now().await;
    advance(TICK).await;
    assert_eq!(fixture.processes.probes().len(), 1);
    start(&fixture.tracker, "t2", BackgroundWorkKind::Bash);
    advance(TICK).await;
    assert_eq!(fixture.processes.probes().len(), 2);
    let second = fixture.tracker.get("c1", "t2").unwrap();
    assert_eq!(second.status, BackgroundTaskStatus::Running);
}
