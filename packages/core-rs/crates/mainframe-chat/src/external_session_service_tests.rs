use super::*;
use crate::test_support::{FakeDeps, external_session, test_chat};
use mainframe_types::chat::ChatStatus;
use mainframe_types::settings_kv::SettingsKv as _;

fn service(deps: &Arc<FakeDeps>) -> ExternalSessionService<FakeDeps> {
    ExternalSessionService::new(deps.clone(), ChatShared::new(deps.clone()))
}

fn titled(title: Option<ImportTitle<'_>>) -> ImportRequest<'_> {
    ImportRequest {
        session_id: "native",
        adapter_id: "claude",
        title,
        ..Default::default()
    }
}

#[tokio::test]
async fn a_sweep_marks_only_open_chats_whose_transcript_is_known_to_be_gone() {
    for (present, changes) in [(Some(false), 1), (None, 0)] {
        let mut active = test_chat("with-session");
        active.vendor_session_id = Some("sess-a".into());
        let mut archived = test_chat("archived");
        archived.vendor_session_id = Some("sess-b".into());
        archived.status = ChatStatus::Archived;
        let deps = FakeDeps::with_chats(vec![active, archived, test_chat("draft")]);
        *deps.adapters.transcript_present.lock().unwrap() = present;

        service(&deps).sweep_transcript_presence("p1").await;

        assert_eq!(
            *deps.adapters.locate_calls.lock().unwrap(),
            [("claude".into(), "sess-a".into())]
        );
        let updates = deps.store.updates.lock().unwrap().len();
        assert_eq!(updates, changes, "updates, present: {present:?}");
        assert_eq!(deps.events().len(), changes, "events, present: {present:?}");
    }
}

#[tokio::test]
async fn an_import_keeps_its_title_when_generation_is_off_or_finds_none() {
    for (disabled, generated, calls) in [("true", Some("Generated"), 0), ("false", None, 1)] {
        let deps = FakeDeps::arc();
        deps.settings
            .set("general", "titleGeneration.disabled", disabled)
            .await
            .unwrap();
        *deps.adapters.generated_title.lock().unwrap() = generated.map(str::to_string);
        let mut chat = test_chat("c1");
        chat.title = Some("Fallback Title".to_string());
        let shared = ChatShared::new(deps.clone());

        generate_import_title(deps.as_ref(), &shared, &mut chat, "first message", "claude").await;

        assert_eq!(
            *deps.adapters.generate_title_calls.lock().unwrap(),
            vec!["first message"; calls],
            "disabled: {disabled}"
        );
        assert_eq!(chat.title.as_deref(), Some("Fallback Title"));
        assert!(deps.store.updates.lock().unwrap().is_empty());
        assert!(deps.events().is_empty());
    }
}

#[tokio::test]
async fn imported_creation_and_generated_title_share_enrichment() {
    let deps = FakeDeps::arc();
    *deps.adapters.generated_title.lock().unwrap() = Some("Generated title".into());
    let prompt = Some(ImportTitle::FirstPrompt("hello"));
    service(&deps)
        .import_session("p1", titled(prompt))
        .await
        .unwrap();
    mainframe_runtime::test_support::poll_until(
        std::time::Duration::from_secs(1),
        std::time::Duration::from_millis(5),
        async || deps.events().len() >= 2,
    )
    .await
    .unwrap();
    let wire = serde_json::to_value(deps.events()).unwrap();
    assert_eq!(wire[0]["type"], "chat.created");
    assert_eq!(wire[1]["type"], "chat.updated");
    for field in [
        "displayStatus",
        "isRunning",
        "worktreeMissing",
        "directoryMissing",
    ] {
        assert!(!wire[0]["chat"][field].is_null());
        assert_eq!(wire[0]["chat"][field], wire[1]["chat"][field]);
    }
}

#[tokio::test]
async fn an_import_keeps_the_name_its_session_already_has() {
    let deps = FakeDeps::arc();
    *deps.adapters.generated_title.lock().unwrap() = Some("Generated title".into());
    let name = Some(ImportTitle::Name("Budget review"));
    let chat = service(&deps)
        .import_session("p1", titled(name))
        .await
        .unwrap();
    tokio::task::yield_now().await;
    assert_eq!(chat.title.as_deref(), Some("Budget review"));
    let generated = deps.adapters.generate_title_calls.lock().unwrap();
    assert!(generated.is_empty(), "{generated:?}");
}

#[tokio::test]
async fn stop_auto_scan_cancels_the_initial_pass() {
    let deps = FakeDeps::arc();
    let service = service(&deps);
    service.start_auto_scan("p1");
    service.stop_auto_scan("p1");
    tokio::task::yield_now().await;
    assert!(deps.events().is_empty());
}

/// Someone who keeps worktrees beside the project's folder finds what ran there.
#[tokio::test]
async fn a_scan_covers_the_projects_worktrees_wherever_they_lie() {
    use mainframe_services::workspace::WorktreeEntry;

    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().canonicalize().unwrap();
    let at = |folder: &str| root.join(folder).to_string_lossy().into_owned();
    let trees = ["shop", "shop-fix", "shop/.worktrees/cart"].map(|folder| {
        std::fs::create_dir_all(root.join(folder)).unwrap();
        std::fs::write(root.join(folder).join(".git"), "").unwrap();
        WorktreeEntry {
            path: at(folder),
            branch: None,
        }
    });
    let ran = [
        "shop",
        "shop/apps/web",
        "shop-fix",
        "shop-fix/apps/web",
        "shop-gone",
    ];
    let sessions = ran.map(|folder| external_session(folder, Some(at(folder))));
    for (project, expected) in [
        ("shop", &ran[..4]),
        ("shop/apps/web", &["shop/apps/web", "shop-fix/apps/web"]),
        ("shop-fix", &["shop-fix", "shop-fix/apps/web"]),
    ] {
        std::fs::create_dir_all(root.join(project)).unwrap();
        let deps = FakeDeps::arc();
        deps.set_project_path(&at(project));
        deps.set_listing(trees.to_vec());
        *deps.external_sessions.lock().unwrap() = sessions.to_vec();
        let page = service(&deps).scan_page("p1", 0, 50).await.unwrap();
        let mut found: Vec<_> = page
            .sessions
            .iter()
            .map(|s| s.session_id.as_str())
            .collect();
        found.sort_unstable();
        let mut expected = expected.to_vec();
        expected.sort_unstable();
        assert_eq!(found, expected, "{project}");
    }
}
