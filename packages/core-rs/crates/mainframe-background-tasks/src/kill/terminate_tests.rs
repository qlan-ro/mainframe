use super::*;
use crate::process::fake::{FakeProcess, FakeProcesses, OnTerm};
use mainframe_runtime::process::Signal::{Kill, Term};

const ROOT: u32 = 42;
const CHILD: u32 = 43;

async fn terminate_root(processes: &FakeProcesses) -> Result<Option<String>, TerminateError> {
    let root = processes.inspect(ROOT).unwrap().unwrap().identity;
    terminate(processes, root).await
}

#[tokio::test(start_paused = true)]
async fn a_root_that_honours_sigterm_is_not_killed() {
    for on_term in [OnTerm::Exit, OnTerm::ExitAndReusePid] {
        let processes = FakeProcesses::new([(ROOT, FakeProcess::new().on_term(on_term))]);
        assert_eq!(terminate_root(&processes).await, Ok(None));
        assert_eq!(processes.signals(), [(ROOT, Term)]);
    }
}

#[tokio::test(start_paused = true)]
async fn whatever_ignores_sigterm_is_killed_even_after_its_parent_exited() {
    let stubborn = FakeProcess::new().on_term(OnTerm::Ignore);
    let processes = FakeProcesses::new([
        (ROOT, FakeProcess::new()),
        (CHILD, stubborn.clone().child_of(ROOT)),
        (44, stubborn.child_of(CHILD)),
        (99, FakeProcess::new()),
    ]);
    assert_eq!(terminate_root(&processes).await, Ok(None));
    assert_eq!(processes.alive(), [99]);
    assert_eq!(
        processes.signals(),
        [
            (ROOT, Term),
            (CHILD, Term),
            (44, Term),
            (CHILD, Kill),
            (44, Kill)
        ]
    );
}

#[tokio::test(start_paused = true)]
async fn a_descendant_that_cannot_be_signalled_is_a_warning() {
    for (child, reason) in [
        (FakeProcess::new().protected(), "permission denied"),
        (FakeProcess::new().unverifiable(), "could not be verified"),
    ] {
        let processes = FakeProcesses::new([
            (ROOT, FakeProcess::new()),
            (CHILD, child.child_of(ROOT)),
            (44, FakeProcess::new().child_of(ROOT)),
        ]);
        let warning = terminate_root(&processes).await.unwrap().unwrap();
        assert!(warning.starts_with("SIGTERM: pid 43: "), "{warning}");
        assert!(warning.contains(reason), "{warning}");
        assert_eq!(processes.alive(), [CHILD]);
    }
}

#[tokio::test(start_paused = true)]
async fn a_failed_child_lookup_is_a_warning_and_the_root_still_stops() {
    let processes = FakeProcesses::new([(ROOT, FakeProcess::new())]);
    processes.fail_child_lookups();
    let warning = terminate_root(&processes).await.unwrap().unwrap();
    assert_eq!(warning, "SIGTERM: pid 42: pgrep: exited with 2");
    assert!(processes.alive().is_empty());
}

#[tokio::test(start_paused = true)]
async fn a_root_that_cannot_be_signalled_is_an_error() {
    let processes = FakeProcesses::new([(ROOT, FakeProcess::new().protected())]);
    let error = terminate_root(&processes).await.unwrap_err();
    assert_eq!(
        error.to_string(),
        "SIGTERM: pid 42: permission denied; SIGKILL: pid 42: permission denied"
    );
}

#[tokio::test(start_paused = true)]
async fn a_pid_that_stopped_writing_between_the_probes_is_not_pinned() {
    let writer = FakeProcess::new().writes("f");
    let processes = FakeProcesses::new([(ROOT, writer.clone()), (CHILD, writer)]);
    processes.on_probe(|table, _| table.insert(ROOT, FakeProcess::new()));
    let pinned = pin_writers(processes.as_ref(), "f", vec![ROOT, CHILD, 77]).await;
    let pids: Vec<_> = pinned.unwrap().verified.iter().map(|w| w.pid).collect();
    assert_eq!(pids, [CHILD]);
}
