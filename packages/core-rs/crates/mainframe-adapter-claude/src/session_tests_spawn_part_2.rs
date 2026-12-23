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
fn appends_the_orchestration_prompt_once_an_orchestration_mcp_launch_is_set() {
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
    assert_eq!(args[i + 1], "How to delegate.");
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
