//! The per-project write lock holds across caller cancellation and across
//! plugin contexts: a write already past its revision check always finishes
//! before another write on the same document checks its revision.
#![cfg(unix)]

use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use super::{
    DocumentError, DocumentPath, LocalDocumentStore, ProjectDocumentStore, ProjectDocuments,
    Revision, WriteCondition, dir_name, local::Probe,
};
use crate::todos::tests_support::{FakeHostDb, build_context_with};
use mainframe_types::plugin::PluginCapability;

const PATH: &str = "lane.md";

/// A probe that parks the first write to reach it until `release` is sent,
/// after reporting on `entered`.
struct Gate {
    entered: Receiver<()>,
    release: Sender<()>,
    probe: Probe,
}

fn gate() -> Gate {
    let (entered_tx, entered) = channel();
    let (release, release_rx) = channel::<()>();
    let parked = Mutex::new(Some((entered_tx, release_rx)));
    let calls = AtomicUsize::new(0);
    let probe = Probe::new(move |at| {
        if at != PATH || calls.fetch_add(1, Ordering::SeqCst) != 0 {
            return;
        }
        let taken = parked.lock().unwrap().take();
        if let Some((entered, release)) = taken {
            entered.send(()).unwrap();
            let _ = release.recv_timeout(Duration::from_secs(10));
        }
    });
    Gate {
        entered,
        release,
        probe,
    }
}

async fn wait_entered(gate: Gate) -> Sender<()> {
    let Gate {
        entered, release, ..
    } = gate;
    tokio::task::spawn_blocking(move || entered.recv_timeout(Duration::from_secs(10)))
        .await
        .unwrap()
        .unwrap();
    release
}

fn spawn_write(
    store: Arc<dyn ProjectDocumentStore>,
    content: &'static str,
    base: &Revision,
) -> tokio::task::JoinHandle<Result<Revision, DocumentError>> {
    let condition = WriteCondition::Matches(base.clone());
    tokio::spawn(async move {
        let path = DocumentPath::parse(PATH).unwrap();
        store.write(&path, content, &condition).await
    })
}

/// While `first` is parked inside its write, `second` (same base revision)
/// must stay blocked; once released, `second` sees `first`'s revision.
async fn assert_serialized(
    first: Arc<dyn ProjectDocumentStore>,
    second: Arc<dyn ProjectDocumentStore>,
    gate: Gate,
    cancel_first: bool,
) {
    let base = Revision::of(b"base");
    let a = spawn_write(Arc::clone(&first), "a", &base);
    let release = wait_entered(gate).await;
    if cancel_first {
        a.abort();
        assert!(a.await.unwrap_err().is_cancelled());
    }
    let mut b = spawn_write(second, "b", &base);
    let early = tokio::time::timeout(Duration::from_millis(300), &mut b).await;
    assert!(
        early.is_err(),
        "a second write passed the lock: {:?}",
        early.map(|joined| joined.unwrap())
    );
    release.send(()).unwrap();
    let b = b.await.unwrap();
    assert!(
        matches!(&b, Err(DocumentError::Conflict { current: Some(current) }) if *current == Revision::of(b"a")),
        "{b:?}"
    );
    let read = first.read(&DocumentPath::parse(PATH).unwrap()).await;
    assert_eq!(read.unwrap().content, "a");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn a_cancelled_write_keeps_the_lock_until_its_replace_finishes() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("docs");
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(root.join(PATH), "base").unwrap();
    let gate = gate();
    let store: Arc<dyn ProjectDocumentStore> =
        Arc::new(LocalDocumentStore::writable(&root).with_probe(gate.probe.clone()));

    assert_serialized(Arc::clone(&store), store, gate, true).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn writers_in_separate_plugin_contexts_share_one_lock() {
    let dir = tempfile::tempdir().unwrap();
    let projects = dir.path().join("projects");
    let docs = projects.join(dir_name("p1")).join("docs");
    std::fs::create_dir_all(&docs).unwrap();
    std::fs::write(docs.join(PATH), "base").unwrap();
    let gate = gate();
    let documents = Arc::new(ProjectDocuments::with_probe(projects, gate.probe.clone()));
    let context = |name: &str| {
        let plugin_dir = dir.path().join(name);
        let caps = vec![PluginCapability::Storage];
        let host = Arc::new(FakeHostDb::default());
        build_context_with(&plugin_dir, caps, host, Arc::clone(&documents)).0
    };
    let (one, two) = (context("one"), context("two"));

    let first = one.projects.documents("p1").unwrap();
    let second = two.projects.documents("p1").unwrap();
    assert_serialized(first, second, gate, false).await;
}
