#[tokio::test]
async fn proxy_spawn_uses_the_selected_models_window_or_the_fallback() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cliproxyapi.conf");
    let body = r#"{"data":[{"id":"gpt-5.4-mini"},{"id":"gpt-6.2-sol"},{"id":"kimi-k3"}]}"#;
    for (selected, window, fallback) in [
        ("gpt-6.2-sol", Some("500000"), None),
        ("kimi-k3", None, Some("1")),
    ] {
        let (port, request) = cliproxy::tests::serve("200 OK", body).await;
        let config = format!("port: {port}\napi-keys:\n  - test-token\n");
        std::fs::write(&path, config).unwrap();
        let proxy = cliproxy::resolve_env(path.to_str(), None, selected)
            .await
            .unwrap();
        request.await.unwrap();
        let env = spawn_env(Some(&proxy));
        let value = |key: &str| env.get(key).unwrap().as_deref();
        assert_eq!(
            value("CLAUDE_CODE_MAX_CONTEXT_TOKENS"),
            window,
            "{selected}"
        );
        assert_eq!(
            value("CLAUDE_CODE_DISABLE_1M_CONTEXT"),
            fallback,
            "{selected}"
        );
    }
}

#[test]
fn appends_the_orchestration_prompt_before_the_file_links_once_a_launch_is_set() {
    let mut o = spawn_opts(None);
    o.orchestration_mcp = Some(mainframe_types::orchestration::OrchestrationMcpLaunch {
        url: "http://127.0.0.1:31415/mcp".into(),
        token: mainframe_types::orchestration::SecretToken::new("tok".into()),
        system_prompt: "How to delegate.".into(),
        only_these_tools: false,
    });
    let (args, _) = build_args(&o, &crate::fork::ResumeTarget::Fresh, false);
    let i = args
        .iter()
        .position(|a| a == "--append-system-prompt")
        .unwrap();
    assert_eq!(
        args[i + 1],
        format!("How to delegate.\n\n{FILE_LINKS_PROMPT}")
    );
}

#[test]
fn combines_the_askuserquestion_and_orchestration_prompts_into_one_flag() {
    let mut o = spawn_opts(None);
    o.system_prompt = Some("enabled".to_string());
    o.orchestration_mcp = Some(mainframe_types::orchestration::OrchestrationMcpLaunch {
        url: "http://127.0.0.1:31415/mcp".into(),
        token: mainframe_types::orchestration::SecretToken::new("tok".into()),
        system_prompt: "How to delegate.".into(),
        only_these_tools: false,
    });
    let (args, _) = build_args(&o, &crate::fork::ResumeTarget::Fresh, false);
    // Exactly one `--append-system-prompt` occurrence: the CLI's own argParser
    // keeps only the last value of a repeated flag, so both pieces of text
    // must ride in the same argv slot (see `append_system_prompt_text`).
    assert_eq!(
        args.iter()
            .filter(|a| *a == "--append-system-prompt")
            .count(),
        1
    );
    let i = args
        .iter()
        .position(|a| a == "--append-system-prompt")
        .unwrap();
    assert!(args[i + 1].contains(MAINFRAME_SYSTEM_PROMPT_APPEND));
    assert!(args[i + 1].contains("How to delegate."));
}

#[test]
fn no_persistence_true_adds_the_flag() {
    let mut o = spawn_opts(None);
    o.no_persistence = Some(true);
    let (args, _) = build_args(&o, &crate::fork::ResumeTarget::Fresh, false);
    assert!(args.iter().any(|a| a == "--no-session-persistence"));
}

#[test]
fn no_persistence_spawn_never_resumes_a_fork_snapshot() {
    let mut o = spawn_opts(None);
    o.no_persistence = Some(true);
    let (args, _) = build_args(
        &o,
        &crate::fork::ResumeTarget::Fork("/snap/n1/parent.jsonl".to_string()),
        false,
    );
    assert!(!args.iter().any(|a| a == "--resume"));
    assert!(!args.iter().any(|a| a == "--fork-session"));
}

#[test]
fn resolve_resume_falls_back_to_fork_source_when_own_transcript_is_missing() {
    let source = mainframe_types::adapter::ForkSource {
        source_session_id: "parent-id".to_string(),
        resume_path: Some("/snap/n1/parent-id.jsonl".to_string()),
        last_turn_id: None,
    };
    let target = crate::fork::resolve_resume(Some("own-id"), false, Some(&source));
    assert_eq!(
        target,
        crate::fork::ResumeTarget::Fork("/snap/n1/parent-id.jsonl".to_string())
    );
    let (args, _) = build_args(&spawn_opts(None), &target, false);
    let i = args.iter().position(|a| a == "--resume").unwrap();
    assert_eq!(args[i + 1], "/snap/n1/parent-id.jsonl");
    assert!(args.iter().any(|a| a == "--fork-session"));
}

#[test]
fn a_spawn_with_an_orchestration_launch_gets_the_mcp_server_after_the_mode_flags() {
    let mut options = spawn_opts(None);
    options.orchestration_mcp = Some(mainframe_types::orchestration::OrchestrationMcpLaunch {
        url: "http://127.0.0.1:31415/mcp".into(),
        token: mainframe_types::orchestration::SecretToken::new("tok".into()),
        system_prompt: "How to delegate.".into(),
        only_these_tools: false,
    });
    let (args, _) = build_args(&options, &crate::fork::ResumeTarget::Fresh, false);
    let at = args.iter().position(|a| a == "--mcp-config").unwrap();
    assert!(at > args.iter().position(|a| a == "--permission-mode").unwrap());
    assert_eq!(args[at + 2], "--allowedTools");
    assert_eq!(args[at + 3], "mcp__mainframe");
    assert!(!args.iter().any(|a| a.contains("tok\"")));

    let (plain, _) = build_args(&spawn_opts(None), &crate::fork::ResumeTarget::Fresh, false);
    assert!(!plain.iter().any(|a| a == "--mcp-config"));
}

#[cfg(unix)]
fn tool_call(id: &str, name: &str, input: Value) -> Value {
    json!({"type": "assistant", "message": {"content": [
        {"type": "tool_use", "id": id, "name": name, "input": input}
    ]}})
}

#[cfg(unix)]
fn tool_output(id: &str, content: &str) -> Value {
    json!({"type": "user", "message": {"content": [
        {"type": "tool_result", "tool_use_id": id, "content": content}
    ]}})
}

/// The todo lists a session resumed from `transcript` publishes while its CLI reports `live`.
#[cfg(unix)]
async fn todo_lists_after_resuming(transcript: &[Value], live: &[Value]) -> Vec<Value> {
    let lines = |events: &[Value]| events.iter().map(|e| format!("{e}\n")).collect::<String>();
    let dir = tempfile::tempdir().unwrap();
    let path = |name: &str| dir.path().join(name).to_str().unwrap().to_owned();
    std::fs::write(path("vendor.jsonl"), lines(transcript)).unwrap();
    std::fs::write(path("claude.live"), lines(live)).unwrap();
    let script = r#"[ "$1" = --version ] && echo 2.1.346 || cat "$0.live""#;
    mainframe_runtime::test_support::write_shell_script(&dir.path().join("claude"), script)
        .unwrap();
    let session = Arc::new(ClaudeSession::new(
        SessionOptions {
            codex_home: None,
            project_path: dir.path().to_str().unwrap().to_owned(),
            chat_id: Some("vendor".to_owned()),
            mainframe_chat_id: "chat".to_owned(),
            session_file_path: Some(path("vendor.jsonl")),
            fork_source: None,
        },
        None,
        Arc::new(BackgroundTaskTracker::new()),
        Arc::new(ClaudeWorkflowStore::new()),
        ResolvedPath::from_value("/usr/bin:/bin"),
    ));
    session.init_weak();
    let sink = Arc::new(crate::events::tests::RecordingSink::default());
    let mut options = spawn_opts(None);
    options.executable_path = Some(path("claude"));
    options.model = Some("opus".to_owned());
    session.spawn(options, Some(sink.clone())).await.unwrap();
    mainframe_runtime::test_support::poll_until(
        Duration::from_secs(5),
        Duration::from_millis(5),
        async || !session.is_spawned(),
    )
    .await
    .unwrap();
    sink.all("on_todo_update")
}

#[cfg(unix)]
#[tokio::test]
async fn a_resumed_session_updates_the_task_list_its_transcript_holds() {
    let status = |task: &str, status: &str| json!({"taskId": task, "status": status});
    let mut sidechain = tool_call("sub", "TaskUpdate", status("2", "completed"));
    sidechain["isSidechain"] = json!(true);
    let transcript = [
        tool_call("a", "TaskCreate", json!({"subject": "Plan"})),
        tool_output("a", "Task #1 created successfully: Plan"),
        tool_call("b", "TaskCreate", json!({"subject": "Refused"})),
        tool_output("b", "The user rejected this call"),
        tool_call("c", "TaskCreate", json!({"subject": "Build"})),
        tool_output("c", "Task #2 created successfully: Build"),
        tool_call("d", "TaskUpdate", status("1", "in_progress")),
        sidechain,
    ];
    let live = [
        tool_call("e", "TaskUpdate", status("1", "completed")),
        tool_call("f", "TaskCreate", json!({"subject": "Ship"})),
        tool_call("g", "TaskUpdate", status("3", "in_progress")),
    ];

    let lists = todo_lists_after_resuming(&transcript, &live).await;

    let item = |content: &str, status: &str| json!({"content": content, "status": status, "activeForm": content});
    let (plan, build) = (item("Plan", "completed"), item("Build", "pending"));
    assert_eq!(
        lists,
        [
            json!([plan, build]),
            json!([plan, build, item("Ship", "pending")]),
            json!([plan, build, item("Ship", "in_progress")]),
        ]
    );
}

#[cfg(unix)]
#[tokio::test]
async fn a_resumed_session_clears_only_a_card_that_shows_its_tasks() {
    let created = [
        tool_call("a", "TaskCreate", json!({"subject": "Plan"})),
        tool_output("a", "Task #1 created successfully: Plan"),
    ];
    let written =
        json!({"todos": [{"content": "Write", "status": "pending", "activeForm": "Writing"}]});
    let replaced = [created.to_vec(), vec![tool_call("b", "TodoWrite", written)]].concat();
    let delete = json!({"taskId": "1", "status": "deleted"});
    let live = [tool_call("c", "TaskUpdate", delete)];

    assert_eq!(
        todo_lists_after_resuming(&created, &live).await,
        [json!([])]
    );
    assert!(todo_lists_after_resuming(&replaced, &live).await.is_empty());
}

#[test]
fn a_read_only_process_has_no_tool_that_changes_anything() {
    let mut options = spawn_opts(Some(ExecutionMode::Yolo));
    options.plan_mode = Some(true);
    options.read_only = true;
    let (args, _) = build_args(&options, &crate::fork::ResumeTarget::Fresh, false);
    let tools = args.iter().position(|arg| arg == "--tools").unwrap();
    assert_eq!(args[tools + 1], "Read,Grep,Glob");
    assert!(args.iter().any(|arg| arg == "--strict-mcp-config"));
    assert!(!args.iter().any(|arg| arg == "--mcp-config"));
    assert_ne!(mode_arg(&args), "plan");
}
