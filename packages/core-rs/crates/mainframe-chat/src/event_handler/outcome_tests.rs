use super::super::tests::{Harness, cell};
use super::*;
use mainframe_types::project_bots::TurnInstructions;

const ANSWER: &str = "I split the charts into their own chunk and measured again.";
const SENTENCE: &str = "Now 286 kB, charts load only on the reports page.";

struct Case {
    name: &'static str,
    /// The model's answer.
    written: Option<&'static str>,
    off: bool,
    bot: bool,
    self_started: bool,
    seen: bool,
    asked: usize,
    pushed: Option<&'static str>,
}

const PLAIN: Case = Case {
    name: "unseen",
    written: Some(SENTENCE),
    off: false,
    bot: false,
    self_started: false,
    seen: false,
    asked: 1,
    pushed: Some(SENTENCE),
};

#[tokio::test(start_paused = true)]
async fn an_unseen_end_is_told_in_one_sentence() {
    for case in [
        PLAIN,
        Case {
            name: "a background command woke a session",
            self_started: true,
            ..PLAIN
        },
        Case {
            name: "a bot answered",
            bot: true,
            ..PLAIN
        },
        Case {
            name: "no model",
            written: None,
            pushed: Some(ANSWER),
            ..PLAIN
        },
        Case {
            name: "the model rambled",
            written: Some("One.\nTwo."),
            pushed: Some(ANSWER),
            ..PLAIN
        },
        Case {
            name: "switched off",
            off: true,
            asked: 0,
            pushed: Some(ANSWER),
            ..PLAIN
        },
        Case {
            name: "a bot reports a finished command",
            bot: true,
            self_started: true,
            asked: 0,
            pushed: Some(ANSWER),
            ..PLAIN
        },
        Case {
            name: "seen at once",
            seen: true,
            asked: 0,
            pushed: None,
            ..PLAIN
        },
    ] {
        check(case).await;
    }
}

/// The chat's own database, where it is the conversation of northwind's coordinator.
fn as_coordinator() -> mainframe_db::actor::SqliteActor<mainframe_db::DatabaseManager> {
    let open = || {
        let db = mainframe_db::DatabaseManager::open(std::path::Path::new(":memory:"))?;
        db.connection().execute_batch(
            "INSERT INTO projects (id, name, path, created_at, last_opened_at)
             VALUES ('p1', 'northwind', '/p', '', '');
             INSERT INTO chats (id, project_id, adapter_id, status, created_at, updated_at)
             VALUES ('c1', 'p1', 'claude', 'active', '', '');
             INSERT INTO project_bots (id, project_id, name, coordinator, chat_id, created_at)
             VALUES ('b1', 'p1', 'Coordinator', 1, 'c1', '')",
        )?;
        Ok(db)
    };
    mainframe_db::actor::SqliteActor::spawn(open).unwrap()
}

async fn check(case: Case) {
    let started = (!case.self_started).then(now_ms);
    let active = cell(ProcessState::Working, started);
    active.lock_recover().chat.title = Some("Trim the bundle".into());
    let h = Harness::new(active.clone());
    *h.deps.push.task_complete.lock_recover() = true;
    *h.deps.adapters.short.answer.lock_recover() = case.written.map(str::to_owned);
    if case.bot {
        *h.deps.store.bot.lock_recover() = Some(Ok(TurnInstructions::default()));
        assert!(h.deps.store.idle_db.set(as_coordinator()).is_ok());
    }
    if case.off {
        use mainframe_types::settings_kv::SettingsKv as _;
        let settings = &h.deps.settings;
        let off = settings.set("general", "titleGeneration.disabled", "true");
        off.await.unwrap();
    }
    let sink = h.sink("c1");
    let text = LeafContent::Text {
        text: ANSWER.into(),
        parent_tool_use_id: None,
    };
    sink.on_message(vec![MessageContent::Leaf(text)], None);
    sink.on_result(SessionResult {
        subtype: Some("success".into()),
        is_error: Some(false),
        cut_off: None,
        total_cost_usd: None,
        usage: None,
        context_tokens: None,
        result: None,
    });
    if case.seen {
        active.lock_recover().chat.unread_at = None;
    }
    // The first yield starts the wait, the later ones let the model answer and the push out.
    tokio::task::yield_now().await;
    tokio::time::advance(SEEN_WAIT * 2).await;
    for _ in 0..20 {
        tokio::task::yield_now().await;
    }

    let name = case.name;
    let prompts = h.deps.adapters.short.prompts.lock_recover().clone();
    assert_eq!(prompts.len(), case.asked, "{name}");
    assert!(
        prompts.iter().all(|prompt| prompt.contains(ANSWER)),
        "{name}"
    );
    let pushes: Vec<_> = h
        .deps
        .push
        .pushes()
        .into_iter()
        .map(|p| (p.title, p.body))
        .collect();
    let called = if case.bot {
        "northwind / Coordinator"
    } else {
        "Trim the bundle"
    };
    let expected = case.pushed.map(|body| (called.to_owned(), body.to_owned()));
    assert_eq!(pushes, Vec::from_iter(expected), "{name}");
    let outcome = active.lock_recover().chat.outcome.clone();
    let told = case.pushed.filter(|body| *body == SENTENCE);
    assert_eq!(outcome.as_deref(), told, "{name}");
}
