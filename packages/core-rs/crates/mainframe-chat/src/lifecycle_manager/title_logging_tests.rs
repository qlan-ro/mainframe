use std::sync::{Arc, Mutex};

use mainframe_types::chat::ChatStatus;
use mainframe_types::events::DaemonEvent;
use mainframe_types::settings_kv::SettingsKv as _;

use super::tests::{chat_over, fake, manager};
use crate::types::ActiveChat;

#[tokio::test]
async fn a_generated_title_reaches_only_a_live_chat_with_the_setting_on() {
    for (case, live, disabled, generated, asked, title) in [
        ("evicted", false, false, Some("Generated"), 0, "Fallback"),
        ("disabled", true, true, Some("Generated"), 0, "Fallback"),
        ("no title", true, false, None, 1, "Fallback"),
        (
            "failed write",
            true,
            false,
            Some("Generated"),
            1,
            "Generated",
        ),
    ] {
        let mut chat = chat_over("c1", None, ChatStatus::Active);
        chat.title = Some("Fallback".into());
        let deps = fake(chat.clone(), Vec::new());
        *deps.adapters.generated_title.lock().unwrap() = generated.map(str::to_string);
        *deps.store.write_failure.lock().unwrap() = Some("write failed".into());
        if disabled {
            deps.settings
                .set("general", "titleGeneration.disabled", "true")
                .await
                .unwrap();
        }
        let mgr = manager(deps.clone());
        let cell = Arc::new(Mutex::new(ActiveChat::new(chat, None)));
        if live {
            let cells = &mgr.shared.active_chats;
            cells.insert("c1".to_string(), cell.clone());
        }

        mgr.do_generate_title("c1", "first message", 0).await;

        let calls = deps.adapters.generate_title_calls.lock().unwrap().clone();
        assert_eq!(calls, vec!["first message"; asked], "{case}");
        assert_eq!(
            cell.lock().unwrap().chat.title.as_deref(),
            Some(title),
            "{case}"
        );
        let events = deps.events();
        if title == "Generated" {
            assert!(
                matches!(events.as_slice(), [
                    DaemonEvent::Error { chat_id: Some(id), .. },
                    DaemonEvent::ChatUpdated { chat, reason: None },
                ] if id == "c1" && chat.title.as_deref() == Some(title)),
                "{case}: {events:?}"
            );
        } else {
            assert!(events.is_empty(), "{case}: {events:?}");
        }
    }
}
