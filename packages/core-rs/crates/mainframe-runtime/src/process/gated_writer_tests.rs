use super::*;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::Duration;
use tokio::io::AsyncReadExt;

const PIPE: usize = 16;

#[derive(Clone, Default)]
struct Probe {
    closed: Arc<AtomicBool>,
    checks: Arc<AtomicUsize>,
    commits: Arc<AtomicUsize>,
}

impl WriteGate for Probe {
    fn admit(&mut self) -> bool {
        self.checks.fetch_add(1, Ordering::SeqCst);
        !self.closed.load(Ordering::SeqCst)
    }
    fn committed(&mut self) {
        self.commits.fetch_add(1, Ordering::SeqCst);
    }
}

fn writer(probe: &Probe) -> (StdinWriter, tokio::io::DuplexStream) {
    let (ours, theirs) = tokio::io::duplex(PIPE);
    let probe = probe.clone();
    let handle = spawn_gated_writer(Some(ours), move |line| {
        if line.starts_with(b"gated") {
            LineAdmission::Gated(Box::new(probe.clone()))
        } else {
            LineAdmission::Write
        }
    });
    (handle, theirs)
}

async fn until(condition: impl Fn() -> bool) {
    tokio::time::timeout(Duration::from_secs(2), async {
        while !condition() {
            tokio::task::yield_now().await;
        }
    })
    .await
    .expect("condition never held");
}

async fn read_exact(pipe: &mut tokio::io::DuplexStream, count: usize) -> Vec<u8> {
    let mut bytes = vec![0; count];
    pipe.read_exact(&mut bytes).await.unwrap();
    bytes
}

#[tokio::test]
async fn a_gate_that_closes_while_the_pipe_is_full_writes_nothing() {
    let probe = Probe::default();
    let (handle, mut pipe) = writer(&probe);
    let filler = vec![b'f'; PIPE];
    handle.write(filler.clone()).await.unwrap();
    handle.write(b"gated line\n".to_vec()).await.unwrap();
    // The gated line passed its first check and now waits for room.
    until(|| probe.checks.load(Ordering::SeqCst) >= 1).await;
    probe.closed.store(true, Ordering::SeqCst);
    assert_eq!(read_exact(&mut pipe, PIPE).await, filler);

    handle.write(b"next\n".to_vec()).await.unwrap();
    assert_eq!(read_exact(&mut pipe, 5).await, b"next\n");
    assert!(probe.checks.load(Ordering::SeqCst) >= 2, "checked again");
    assert_eq!(probe.commits.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn an_open_gate_writes_the_line_and_reports_the_commit() {
    let probe = Probe::default();
    let (handle, mut pipe) = writer(&probe);
    handle.write(b"gated\n".to_vec()).await.unwrap();
    assert_eq!(read_exact(&mut pipe, 6).await, b"gated\n");
    until(|| probe.commits.load(Ordering::SeqCst) == 1).await;
}
