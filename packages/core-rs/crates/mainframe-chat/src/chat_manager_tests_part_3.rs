#[tokio::test]
async fn does_not_touch_a_chat_whose_process_state_is_null() {
    let deps = FakeDeps::with_chats(vec![stored("c-null", Some(None))]);
    let mgr = ChatManager::new(deps.clone());
    mgr.recover_stale_working_state();
    assert_eq!(
        deps.chats_get("c-null").unwrap().unwrap().process_state,
        Some(None)
    );
}

#[tokio::test]
async fn resets_every_working_chat_when_multiple_are_stale() {
    let deps = FakeDeps::with_chats(vec![
        stored("w1", Some(Some(ProcessState::Working))),
        stored("w2", Some(Some(ProcessState::Working))),
        stored("ok", Some(Some(ProcessState::Idle))),
    ]);
    let mgr = ChatManager::new(deps.clone());
    mgr.recover_stale_working_state();
    assert_eq!(
        deps.chats_get("w1").unwrap().unwrap().process_state,
        Some(Some(ProcessState::Idle))
    );
    assert_eq!(
        deps.chats_get("w2").unwrap().unwrap().process_state,
        Some(Some(ProcessState::Idle))
    );
    assert_eq!(
        deps.chats_get("ok").unwrap().unwrap().process_state,
        Some(Some(ProcessState::Idle))
    );
}

// ── Command routing ──────────────────────

fn cmd_chat() -> Chat {
    let mut c = test_chat("chat-1");
    c.title = Some("Test chat".to_string());
    c.process_state = Some(Some(ProcessState::Idle));
    c
}

fn cmd_manager() -> (ChatManager, Arc<RecSession>) {
    let deps = FakeDeps::with_chats(vec![cmd_chat()]);
    let mgr = ChatManager::new(deps);
    let session = RecSession::new("chat-1", false, true);
    seed_active(&mgr, "chat-1", cmd_chat(), session.clone());
    (mgr, session)
}

#[tokio::test]
async fn calls_send_command_with_args_when_provided() {
    let (mgr, session) = cmd_manager();
    mgr.send_message(
        "chat-1",
        "/init --scope project",
        None,
        Some(CommandMeta {
            name: "init".to_string(),
            source: "claude".to_string(),
            args: Some("--scope project".to_string()),
        }),
    )
    .await
    .unwrap();
    let cmds = session.send_command_calls.lock().unwrap();
    assert_eq!(cmds.len(), 1);
    assert_eq!(cmds[0].0, "init");
    assert_eq!(cmds[0].1.as_deref(), Some("--scope project"));
}

#[tokio::test]
async fn a_mainframe_command_sends_its_template_then_the_typed_input_wrapped() {
    let template = mainframe_services::commands::find_mainframe_command("launch-config")
        .and_then(|command| command.prompt_template)
        .unwrap();
    let cases = [
        (
            "template alone",
            "launch-config",
            None,
            Some(template.as_str()),
            None,
        ),
        (
            "template then input",
            "launch-config",
            Some("only the api"),
            Some(template.as_str()),
            Some("The user added:\nonly the api"),
        ),
        (
            "input without a template",
            "greet",
            Some("Say hello"),
            None,
            Some("Say hello"),
        ),
    ];
    for (case, name, args, template, input) in cases {
        let (mgr, session) = cmd_manager();
        let command = CommandMeta {
            name: name.to_string(),
            source: "mainframe".to_string(),
            args: args.map(str::to_string),
        };
        mgr.send_message("chat-1", &format!("/{name}"), None, Some(command))
            .await
            .unwrap();
        let calls = session.send_message_calls.lock().unwrap();
        assert_eq!(calls.len(), 1, "{case}");
        let sent = &calls[0].0;
        assert!(
            sent.contains(&format!("<mainframe-command name=\"{name}\"")),
            "{case}"
        );
        assert!(sent.contains("<mainframe-command-response"), "{case}");
        let body_at = |part: Option<&str>| part.map(|part| sent.find(part).expect(case));
        let (template_at, input_at) = (body_at(template), body_at(input));
        if let (Some(template_at), Some(input_at)) = (template_at, input_at) {
            assert!(
                template_at < input_at,
                "{case}: the input follows the template"
            );
        }
        assert!(
            session.send_command_calls.lock().unwrap().is_empty(),
            "{case}"
        );
    }
}

#[tokio::test]
async fn calls_plain_send_message_with_raw_content_when_no_metadata() {
    let (mgr, session) = cmd_manager();
    mgr.send_message("chat-1", "Hello world", None, None)
        .await
        .unwrap();
    let calls = session.send_message_calls.lock().unwrap();
    assert_eq!(calls.len(), 1);
    assert_eq!(calls[0].0, "Hello world");
    assert!(session.send_command_calls.lock().unwrap().is_empty());
}

#[tokio::test]
async fn sends_unknown_slash_command_as_plain_text() {
    let (mgr, session) = cmd_manager();
    mgr.send_message("chat-1", "/insights", None, None)
        .await
        .unwrap();
    let calls = session.send_message_calls.lock().unwrap();
    assert_eq!(calls.len(), 1);
    assert_eq!(calls[0].0, "/insights");
    assert!(session.send_command_calls.lock().unwrap().is_empty());
}

#[tokio::test]
async fn sends_unknown_slash_command_with_args_as_plain_text() {
    let (mgr, session) = cmd_manager();
    mgr.send_message("chat-1", "/branch feature/my-feature", None, None)
        .await
        .unwrap();
    let calls = session.send_message_calls.lock().unwrap();
    assert_eq!(calls.len(), 1);
    assert_eq!(calls[0].0, "/branch feature/my-feature");
    assert!(session.send_command_calls.lock().unwrap().is_empty());
}

// ── command-first title (#257) ───────────────────────────────────────────────

fn title_cmd_manager(title: Option<&str>) -> (ChatManager, Arc<FakeDeps>, Arc<RecSession>) {
    let mut chat = test_chat("chat-1");
    chat.title = title.map(str::to_string);
    chat.process_state = Some(Some(ProcessState::Idle));
    let deps = FakeDeps::with_chats(vec![chat.clone()]);
    let mgr = ChatManager::new(deps.clone());
    let session = RecSession::new("chat-1", false, true);
    seed_active(&mgr, "chat-1", chat, session.clone());
    (mgr, deps, session)
}
