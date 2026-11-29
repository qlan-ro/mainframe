use super::*;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::AsyncReadExt;

const PIPE: usize = 16;

/// A gate that records each attempt's outcome and refuses once closed.
#[derive(Clone, Default)]
struct Probe {
    closed: Arc<AtomicBool>,
    attempts: Arc<Mutex<Vec<Option<FirstWrite>>>>,
    commits: Arc<Mutex<usize>>,
}

impl WriteGate for Probe {
    fn admit(&mut self, write: &mut dyn FnMut() -> FirstWrite) {
        let outcome = (!self.closed.load(Ordering::SeqCst)).then(write);
        self.attempts.lock().unwrap().push(outcome);
    }
    fn committed(&mut self) {
        *self.commits.lock().unwrap() += 1;
    }
}

impl Probe {
    fn attempts(&self) -> Vec<Option<FirstWrite>> {
        self.attempts.lock().unwrap().clone()
    }
    fn commits(&self) -> usize {
        *self.commits.lock().unwrap()
    }
}

fn writer<W: AsyncWrite + Unpin + Send + 'static>(probe: &Probe, ours: W) -> StdinWriter {
    let probe = probe.clone();
    spawn_gated_writer(Some(ours), move |line| {
        if line.starts_with(b"gated") {
            LineAdmission::Gated(Box::new(probe.clone()))
        } else {
            LineAdmission::Write
        }
    })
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
async fn a_full_pipe_releases_the_gate_and_checks_again_once_there_is_room() {
    let probe = Probe::default();
    let (ours, mut pipe) = tokio::io::duplex(PIPE);
    let handle = writer(&probe, ours);
    let filler = vec![b'f'; PIPE];
    handle.write(filler.clone()).await.unwrap();
    handle.write(b"gated line\n".to_vec()).await.unwrap();
    // The check passed but the pipe had no room: nothing went out, nothing
    // is committed, and the gate returned.
    until(|| probe.attempts() == [Some(FirstWrite::Full)]).await;
    assert_eq!(probe.commits(), 0);

    probe.closed.store(true, Ordering::SeqCst);
    assert_eq!(read_exact(&mut pipe, PIPE).await, filler);
    handle.write(b"next\n".to_vec()).await.unwrap();
    assert_eq!(read_exact(&mut pipe, 5).await, b"next\n");
    assert_eq!(probe.attempts(), [Some(FirstWrite::Full), None]);
    assert_eq!(probe.commits(), 0);
}

#[tokio::test]
async fn an_open_gate_writes_the_line_from_inside_its_check() {
    let probe = Probe::default();
    let (ours, mut pipe) = tokio::io::duplex(PIPE);
    let handle = writer(&probe, ours);
    handle.write(b"gated\n".to_vec()).await.unwrap();
    assert_eq!(read_exact(&mut pipe, 6).await, b"gated\n");
    until(|| probe.commits() == 1).await;
    assert_eq!(probe.attempts(), [Some(FirstWrite::Accepted)]);
}

#[tokio::test]
async fn a_failed_first_write_is_reported_to_the_gate_and_stops_the_writer() {
    let probe = Probe::default();
    let (ours, pipe) = tokio::io::duplex(PIPE);
    drop(pipe);
    let handle = writer(&probe, ours);
    handle.write(b"gated\n".to_vec()).await.unwrap();
    until(|| handle.is_closed()).await;
    assert_eq!(probe.attempts(), [Some(FirstWrite::Failed)]);
    assert_eq!(probe.commits(), 0);
}
