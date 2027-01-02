//! What a restart asks again: a transcript that ends in an open call does not
//! say whether the call waited for the person or was running.
use super::*;
use crate::chat_surface::{ChatSurface, ChatSurfaceEvent};
use mainframe_adapter_api::test_support::FakeSession;
use mainframe_types::adapter::{ControlRequest, ControlResponse};
use serde_json::json;
use std::sync::atomic::Ordering;
use std::time::Duration;

fn deps_with_an_open_call() -> Arc<FakeDeps> {
    let mut chat = test_chat("c1");
    chat.vendor_session_id = Some("session".into());
    let deps = FakeDeps::with_chats(vec![chat]);
    let call = json!({"id": "m1", "chatId": "c1", "type": "assistant", "timestamp": "",
        "content": [{"type": "tool_use", "id": "call", "name": "Bash", "input": {}}]});
    *deps.adapters.history.lock().unwrap() = Some(vec![serde_json::from_value(call).unwrap()]);
    deps
}

fn request() -> ControlRequest {
    serde_json::from_value(
        json!({"requestId": "ask", "toolName": "Bash", "toolUseId": "call",
        "input": {}, "suggestions": []}),
    )
    .unwrap()
}

fn allow() -> ControlResponse {
    serde_json::from_value(
        json!({"requestId": "ask", "toolUseId": "call", "toolName": "Bash",
        "behavior": "allow"}),
    )
    .unwrap()
}

#[tokio::test]
async fn a_restart_asks_again_only_about_a_call_that_still_waited_for_the_person() {
    for (case, asked, end, shown) in [
        ("a command cut off as it ran", false, "", false),
        ("a request left open", true, "", true),
        ("a request the closing app withdrew", true, "closing", true),
        ("a request withdrawn before", true, "withdrawn", false),
        (
            "an allowed command cut off as it ran",
            true,
            "allowed",
            false,
        ),
    ] {
        let deps = deps_with_an_open_call();
        let before = ChatManager::new(deps.clone());
        let session = Arc::new(FakeSession {
            spawned: true,
            ..Default::default()
        });
        seed_active(&before, "c1", test_chat("c1"), session);
        let sink = before.event_handler.build_sink("c1", None);
        if asked {
            sink.on_permission(request());
        }
        let shared = &before.shared;
        shared.stopping.store(end == "closing", Ordering::SeqCst);
        match end {
            "allowed" => before.respond_to_permission("c1", allow()).await.unwrap(),
            "" => {}
            _ => sink.on_permission_cancelled("ask"),
        }

        let after = ChatManager::new(deps);
        after.load_chat("c1").await;

        assert_eq!(after.get_messages("c1").await.len(), 1, "{case}");
        let open = after.shared.permissions.lock().unwrap().raised("c1");
        let open: Vec<_> = open.iter().map(|r| r.tool_use_id.as_str()).collect();
        assert_eq!(open == ["call"], shown, "{case}");
    }
}

#[tokio::test]
async fn a_request_withdrawn_while_it_is_being_stored_is_not_stored_as_waiting() {
    let deps = deps_with_an_open_call();
    let manager = ChatManager::new(deps.clone());
    let sink = manager.event_handler.build_sink("c1", None);
    let (stored, second) = std::sync::mpsc::channel();
    let withdraw = {
        let sink = sink.clone();
        move || {
            tokio::task::spawn_blocking(move || {
                sink.on_permission_cancelled("ask");
                let _ = stored.send(());
            });
            // It has to wait its turn, so this runs out.
            let _ = second.recv_timeout(Duration::from_millis(200));
        }
    };
    *deps.store.asked_write_hook.lock().unwrap() = Some(Box::new(withdraw));

    sink.on_permission(request());

    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(5),
        Duration::from_millis(5),
        async || deps.asked_calls("c1").unwrap().is_empty(),
    )
    .await
    .unwrap();
}

#[derive(Default)]
struct Resolved(Mutex<Vec<String>>);

impl ChatSurface for Resolved {
    fn on_chat_surface_event(&self, event: ChatSurfaceEvent) {
        if let ChatSurfaceEvent::GateResolved { request_id, .. } = event {
            self.0.lock().unwrap().push(request_id);
        }
    }
}

#[tokio::test]
async fn a_new_message_after_a_restart_drops_the_old_request_so_the_next_one_shows() {
    let deps = deps_with_an_open_call();
    *deps.adapters.spawn_ok.lock().unwrap() = true;
    deps.set_asked_calls("c1", &["call".into()]).unwrap();
    let surface = Arc::new(Resolved::default());
    let manager = ChatManager::new(deps).with_chat_surface(surface.clone());
    manager.load_chat("c1").await;
    let open = || {
        let raised = manager.shared.permissions.lock().unwrap().raised("c1");
        let ids = raised.into_iter().map(|r| r.request_id);
        ids.collect::<Vec<_>>()
    };
    let [old] = &open()[..] else {
        panic!("the old request is asked again")
    };

    manager
        .send_message("c1", "never mind, do this", None, None)
        .await
        .unwrap();
    assert_eq!(*surface.0.lock().unwrap(), std::slice::from_ref(old));
    let sink = manager.event_handler.build_sink("c1", None);
    sink.on_permission(request());
    assert_eq!(open(), ["ask"]);

    let late = ControlResponse {
        request_id: old.clone(),
        ..allow()
    };
    manager.respond_to_permission("c1", late).await.unwrap();
    assert_eq!(open(), ["ask"], "a late answer to the old request");
}
