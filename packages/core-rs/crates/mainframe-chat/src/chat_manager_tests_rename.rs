//! `rename_chat` against first-message titling: a rename stored while a
//! title is still being generated keeps its place.

use super::*;
use crate::chat_manager::RenameError;
use crate::chat_surface::{ChatSurface, ChatSurfaceEvent};

#[derive(Default)]
struct Titles(Mutex<Vec<String>>);

impl ChatSurface for Titles {
    fn on_chat_surface_event(&self, event: ChatSurfaceEvent) {
        if let ChatSurfaceEvent::TitleChanged { title, .. } = event {
            self.0.lock().unwrap().push(title);
        }
    }
}

fn last_broadcast_title(deps: &FakeDeps) -> Option<String> {
    deps.events()
        .into_iter()
        .rev()
        .find_map(|event| match event {
            DaemonEvent::ChatUpdated { chat, .. } => chat.title,
            _ => None,
        })
}

#[tokio::test]
async fn a_rename_while_the_title_is_generated_keeps_the_renamed_title() {
    let (mgr, deps, _session) = title_cmd_manager(None);
    let titles = Arc::new(Titles::default());
    let mgr = mgr.with_chat_surface(titles.clone());
    *deps.adapters.generated_title.lock().unwrap() = Some("Generated".to_string());
    let gate = Arc::new(tokio::sync::Notify::new());
    *deps.adapters.title_gate.lock().unwrap() = Some(gate.clone());

    mgr.send_message("chat-1", "Hello world", None, None)
        .await
        .unwrap();
    settle().await;
    let stored = mgr.rename_chat("chat-1", "  My \n  rename ").unwrap();
    gate.notify_one();
    settle().await;

    assert_eq!(stored, "My rename");
    assert_eq!(deps.adapters.generate_title_calls.lock().unwrap().len(), 1);
    assert_eq!(
        deps.chats_get("chat-1").unwrap().unwrap().title.as_deref(),
        Some("My rename")
    );
    assert_eq!(last_broadcast_title(&deps).as_deref(), Some("My rename"));
    assert_eq!(*titles.0.lock().unwrap(), ["Hello world", "My rename"]);
}

#[tokio::test]
async fn a_renamed_chat_is_not_titled_again_by_its_next_message() {
    let (mgr, deps, _session) = title_cmd_manager(Some("Old"));
    deps.set_pending_fork("chat-1", fork_pending());
    mgr.rename_chat("chat-1", PROVISIONAL).unwrap();

    mgr.send_message("chat-1", "Let's dig in", None, None)
        .await
        .unwrap();
    settle().await;

    assert!(
        deps.adapters
            .generate_title_calls
            .lock()
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        deps.chats_get("chat-1").unwrap().unwrap().title.as_deref(),
        Some(PROVISIONAL)
    );
}

#[tokio::test]
async fn a_blank_title_or_an_unknown_chat_is_refused_and_stores_nothing() {
    let (mgr, deps, _session) = title_cmd_manager(Some("Kept"));

    assert!(matches!(
        mgr.rename_chat("chat-1", " \n\t "),
        Err(RenameError::Blank)
    ));
    assert!(matches!(
        mgr.rename_chat("missing", "Title"),
        Err(RenameError::NotFound(_))
    ));

    assert!(titles_written(&deps).is_empty());
    assert_eq!(
        deps.chats_get("chat-1").unwrap().unwrap().title.as_deref(),
        Some("Kept")
    );
}
