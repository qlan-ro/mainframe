use super::super::test_support::{connected, next_line};
use super::*;
use mainframe_adapter_api::compaction_state::CompactionState;
use mainframe_adapter_api::test_support::RecordingSink;
use tokio::sync::mpsc;

/// A session whose app-server notifications reach a recording sink.
struct Idle {
    session: CodexSession,
    client: Arc<JsonRpcClient>,
    lines: mpsc::Receiver<Vec<u8>>,
    sink: Arc<RecordingSink>,
    maintenance: Arc<CompactionState>,
}

impl Idle {
    fn new() -> Self {
        let (session, client, lines) = connected();
        let maintenance = session.state.lock().unwrap().maintenance.clone();
        Self {
            session,
            client,
            lines,
            sink: Arc::default(),
            maintenance,
        }
    }
    fn request(&self, id: &str) -> NativeCompactionRequest {
        NativeCompactionRequest {
            id: id.into(),
            session_generation: self.session.id.clone(),
            origin: CompactionOrigin::Idle,
            command_uuid: "command".into(),
        }
    }
    fn notify(&self, method: &str, params: Value) {
        let sink: Arc<dyn SessionSink> = self.sink.clone();
        let mut state = self.session.state.lock().unwrap();
        handle_notification(method, &params, &sink, &mut state);
    }
    /// The canonical end of a compaction: the item `id` of `thread`.
    fn item_completed(&self, thread: &str, id: &str) {
        let item = json!({"id":id,"type":"contextCompaction"});
        self.notify("item/completed", json!({"threadId":thread,"item":item}));
    }
    fn legacy_completed(&self) {
        self.notify("thread/compacted", json!({"threadId":"thread"}));
    }
    fn compactions(&self) -> usize {
        self.sink.compactions.lock().unwrap().len()
    }
    fn emitted(&self) -> bool {
        self.session.state.lock().unwrap().compaction_emitted
    }
    /// Compacts over the RPC, which `end` completes after its empty ack.
    async fn compact(&mut self, id: &str, end: impl FnOnce(&Self)) -> CompactionMetadata {
        let mut lines = std::mem::replace(&mut self.lines, mpsc::channel(1).1);
        let call = self.session.compact_idle(self.request(id));
        tokio::pin!(call);
        let (_, rpc) = next_line(call.as_mut(), &mut lines).await;
        assert_eq!(rpc["method"], "thread/compact/start");
        assert_eq!(rpc["params"], json!({"threadId":"thread"}));
        self.client.test_acknowledge(rpc["id"].as_i64().unwrap());
        tokio::select! {
            early = &mut call => panic!("ack fabricated completion {early:?}"),
            () = tokio::task::yield_now() => {}
        }
        assert!(!self.session.ready_for_input());
        end(self);
        let metadata = call.await.unwrap();
        assert_eq!(metadata.request_id, id);
        assert!(self.session.ready_for_input());
        self.lines = lines;
        metadata
    }
}

#[tokio::test]
async fn each_native_request_owns_the_one_completion_it_caused() {
    let mut idle = Idle::new();
    idle.session.state.lock().unwrap().compaction_emitted = true;
    let metadata = idle
        .compact("one", |idle| idle.item_completed("thread", "item-1"))
        .await;
    assert_eq!(metadata.vendor_id.as_deref(), Some("item-1"));
    // The same end, reported again in both forms, is no second compaction.
    idle.item_completed("thread", "item-1");
    idle.legacy_completed();
    assert_eq!(idle.compactions(), 1);

    idle.compact("two", |idle| idle.item_completed("thread", "item-2"))
        .await;
    // The legacy form of "two" never came, so this one is the next request's.
    idle.compact("three", Idle::legacy_completed).await;
    assert_eq!(idle.compactions(), 3);
}

#[tokio::test]
async fn a_rejected_rpc_releases_readiness_without_success() {
    let mut idle = Idle::new();
    let call = idle.session.compact_idle(idle.request("rejected"));
    tokio::pin!(call);
    let (_, rpc) = next_line(call.as_mut(), &mut idle.lines).await;
    idle.client.test_reject(rpc["id"].as_i64().unwrap());
    assert!(call.await.is_err());
    assert!(idle.session.ready_for_input());
}

#[tokio::test]
async fn timeout_quarantines_the_late_end_and_never_labels_a_newer_request() {
    let late_item: fn(&Idle) = |idle| idle.item_completed("thread", "old-item");
    let late_legacy: fn(&Idle) = |idle| {
        idle.legacy_completed();
        idle.session.remember_compaction_boundary("old-item");
    };
    for (name, late) in [("item", late_item), ("legacy", late_legacy)] {
        let idle = Idle::new();
        let old = idle.maintenance.begin(idle.request("old")).unwrap();
        assert!(idle.maintenance.wait(old, 1).await.is_err());
        assert!(idle.maintenance.begin(idle.request("new")).is_err());
        late(&idle);
        assert_eq!(idle.compactions(), 0, "{name}");
        assert!(idle.session.ready_for_input(), "{name}");

        let new = idle.maintenance.begin(idle.request("new")).unwrap();
        idle.item_completed("thread", "old-item");
        assert_eq!(idle.compactions(), 0, "{name}");
        assert!(!idle.session.ready_for_input(), "{name}");
        idle.item_completed("thread", "new-item");
        let metadata = idle.maintenance.wait(new, 10).await.unwrap();
        assert_eq!(metadata.request_id, "new", "{name}");
        assert_eq!(idle.compactions(), 1, "{name}");
    }
}

#[tokio::test]
async fn a_legacy_only_end_invents_no_counts_and_leaves_the_next_compaction_alone() {
    let idle = Idle::new();
    let receiver = idle.maintenance.begin(idle.request("legacy")).unwrap();
    idle.notify("thread/compacted", json!({"threadId":"other"}));
    assert!(!idle.session.ready_for_input());
    idle.notify("thread/compacted", json!({}));
    let metadata = idle.maintenance.wait(receiver, 10).await.unwrap();
    assert_eq!(
        (metadata.before_tokens, metadata.after_tokens),
        (None, None)
    );
    idle.session.remember_compaction_boundary("old-item");

    let turn = json!({"threadId":"thread","turn":{"id":"real-turn"}});
    idle.notify("turn/started", turn);
    idle.item_completed("thread", "old-item");
    assert!(!idle.emitted());
    idle.item_completed("thread", "new-item");
    assert!(idle.emitted());
    assert_eq!(idle.compactions(), 1);
}

#[test]
fn a_childs_compaction_leaves_the_parents_compaction_gate_open() {
    let idle = Idle::new();
    let card =
        json!({"type":"subAgentActivity","id":"card","kind":"started","agentThreadId":"child"});
    idle.notify("item/completed", json!({"threadId":"thread","item":card}));
    let item = json!({"type":"contextCompaction","id":"child-compact"});
    idle.notify("item/started", json!({"threadId":"child","item":item}));
    idle.item_completed("child", "child-compact");
    assert!(!idle.emitted());
    idle.item_completed("thread", "parent-compact");
    assert!(idle.emitted());
    let seen = idle.session.state.lock().unwrap().compact_item_ids.clone();
    assert_eq!(seen, ["parent-compact".to_owned()].into());
}
