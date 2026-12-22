//! A composed chat's full load pinned to every source it read
//! (`segments::pins`): the layout, and each native session's transcript.
use super::*;

/// A composed manager whose native sessions read real files, so their stamps
/// can be checked; the files stay as long as the directory does.
struct Pinned {
    deps: Arc<FakeDeps>,
    store: Arc<FakeStore>,
    manager: ChatManager,
    sessions: HashMap<&'static str, Arc<FakeSession>>,
    files: HashMap<&'static str, std::path::PathBuf>,
    _dir: tempfile::TempDir,
}

fn pinned((layout, transcripts): (SegmentLayout, Vec<Transcript>)) -> Pinned {
    let dir = tempfile::tempdir().unwrap();
    let mut chat = test_chat("c1");
    let active = layout.active().unwrap().native_session_ref.clone();
    let active = layout.native(&active).unwrap();
    chat.adapter_id = active.adapter_id.clone();
    chat.vendor_session_id = active.native_session_id.clone();
    let deps = FakeDeps::with_chats(vec![chat]);
    let store = FakeStore::with_layout(layout);
    deps.set_segment_store(store.clone());
    let (mut sessions, mut files) = (HashMap::new(), HashMap::new());
    for t in transcripts {
        let file = dir.path().join(format!("{}.jsonl", t.provider_id));
        std::fs::write(&file, t.provider_id).unwrap();
        let session = Arc::new(FakeSession {
            history: t.messages,
            history_sources: vec![file.clone()],
            history_fails: Some(Arc::new(Default::default())),
            ..Default::default()
        });
        let natives = &deps.adapters.sessions_by_native;
        natives
            .lock()
            .unwrap()
            .insert(t.provider_id.into(), session.clone());
        sessions.insert(t.provider_id, session);
        files.insert(t.provider_id, file);
    }
    let manager = ChatManager::new(deps.clone());
    Pinned {
        deps,
        store,
        manager,
        sessions,
        files,
        _dir: dir,
    }
}

type Change = fn(&Pinned);

fn append(fixture: &Pinned, provider_id: &str) {
    use std::io::Write as _;
    let mut file = std::fs::OpenOptions::new()
        .append(true)
        .open(&fixture.files[provider_id])
        .unwrap();
    file.write_all(b"\nanother turn").unwrap();
}

#[tokio::test]
async fn a_composed_load_is_pinned_until_any_source_or_the_layout_changes() {
    let changes: [(&str, Change); 6] = [
        ("the oldest native's transcript grows", |f| append(f, "a-1")),
        ("a middle native's transcript grows", |f| append(f, "b-1")),
        ("the active native's transcript grows", |f| append(f, "d-1")),
        ("a transcript goes missing", |f| {
            std::fs::remove_file(&f.files["b-1"]).unwrap()
        }),
        ("a segment's bound moves", |f| {
            f.store.layout.lock().unwrap().segments[1].end_bound_message_id = Some("b2".into());
        }),
        ("a native gets a new provider session", |f| {
            f.store.layout.lock().unwrap().natives[1].native_session_id = Some("b-2".into());
        }),
    ];
    for (name, change) in changes {
        let fixture = pinned(several_switches());
        fixture.manager.get_messages("c1").await;
        let validation = fixture.manager.history_validation("c1").expect(name);
        assert!(
            fixture.manager.validate_history("c1", &validation).await,
            "{name}"
        );

        change(&fixture);
        assert!(
            !fixture.manager.validate_history("c1", &validation).await,
            "{name}"
        );
    }
}

#[tokio::test]
async fn a_compose_that_misses_a_native_is_never_pinned() {
    let misses: [(&str, Change); 3] = [
        ("an older Claude transcript fails to load", |f| {
            f.sessions["a-1"]
                .history_fails
                .as_ref()
                .unwrap()
                .store(true, Ordering::SeqCst);
        }),
        ("an older Codex transcript fails to load", |f| {
            f.sessions["b-1"]
                .history_fails
                .as_ref()
                .unwrap()
                .store(true, Ordering::SeqCst);
        }),
        ("a native's session cannot be opened", |f| {
            f.store.layout.lock().unwrap().natives[1].native_session_id = Some("nobody".into());
        }),
    ];
    for (name, miss) in misses {
        let fixture = pinned(several_switches());
        miss(&fixture);
        assert!(
            !fixture.manager.get_messages("c1").await.is_empty(),
            "{name}"
        );
        assert!(fixture.manager.history_validation("c1").is_none(), "{name}");
    }
}

#[tokio::test]
async fn the_turn_end_refresh_of_a_composed_chat_is_its_full_load_and_pin() {
    for fixture in [
        claude_then_codex as fn() -> _,
        codex_then_claude,
        several_switches,
    ] {
        let fixture = pinned(fixture());
        let refreshed = fixture.manager.refresh_history_cache("c1").await.unwrap();

        let full = fixture.manager.get_messages("c1").await;
        let display = fixture.deps.prepare_messages_for_client("c1", &full, None);
        assert_eq!(refreshed.messages, display);
        assert!(
            fixture
                .manager
                .validate_history("c1", &refreshed.validation)
                .await
        );
        assert!(fixture.manager.history_refresh_spawns_process("c1"));
    }
}

#[tokio::test]
async fn a_served_tail_whose_sources_held_needs_no_resync_after_the_full_load() {
    for (grows, resyncs) in [(false, 0), (true, 1)] {
        let fixture = pinned(claude_then_codex());
        fixture.manager.get_messages("c1").await;
        // As a restart reads it from the stored tail.
        let validation = fixture.manager.history_validation("c1").unwrap();
        let validation = serde_json::from_value(serde_json::to_value(validation).unwrap()).unwrap();
        let surface = Arc::new(Resyncs::default());
        let manager = ChatManager::new(fixture.deps.clone()).with_chat_surface(surface.clone());
        if grows {
            append(&fixture, "x-1");
        }
        assert_eq!(
            manager.validate_initial_history("c1", &validation).await,
            !grows
        );
        manager.mark_initial_history_served("c1", validation);

        manager.load_chat("c1").await;
        assert_eq!(surface.0.load(Ordering::SeqCst), resyncs, "grown: {grows}");
    }
}
