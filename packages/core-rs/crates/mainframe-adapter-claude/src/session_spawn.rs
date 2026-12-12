use super::*;
impl ClaudeSession {
    pub async fn spawn(
        &self,
        options: SessionSpawnOptions,
        sink: Option<Arc<dyn SessionSink>>,
    ) -> Result<AdapterProcess, AdapterError> {
        let active_sink = sink.unwrap_or_else(|| Arc::new(NullSink));
        self.record_chosen_model(options.model.as_deref());
        let (options, proxy_env) = self.endpoint_options(options).await?;
        let (options, executable, resume_target, include_partial) =
            self.probe_spawn_options(options).await?;
        let (args, base_mode) = build_args(&options, &resume_target, include_partial);
        self.reset_permission_report(&base_mode, options.plan_mode == Some(true));
        self.permission_report.lock_recover().sink = Some(Arc::downgrade(&active_sink));
        *self.base_permission_mode.lock_recover() = base_mode;

        let real = tokio::fs::canonicalize(&self.project_path)
            .await
            .map_err(|_| AdapterError::ProjectDirMissing(self.project_path.clone()))?;
        self.state().real_project_path = real.to_string_lossy().to_string();

        let mut cmd = build_spawn_command(
            &executable,
            &args,
            &self.project_path,
            self.resolved_path.as_str(),
            proxy_env.as_ref(),
        );
        crate::orchestration_args::apply_orchestration_env(
            &mut cmd,
            options.orchestration_mcp.as_ref(),
        );
        let mut child = cmd.spawn()?;

        let pid = child.id().unwrap_or(0);
        self.start_stdin(child.stdin.take());
        self.apply_spawn_tuning(&options);
        let pumps = [
            self.start_output(child.stdout.take(), active_sink.clone(), handle_stdout),
            self.start_stderr(child.stderr.take(), active_sink.clone()),
        ]
        .into_iter()
        .flatten()
        .collect();
        let process = mainframe_runtime::process::ManagedProcess::spawn(child, pumps);
        let handle = self.bind_child(pid, &process);
        self.wait_for_exit(process.exit(), handle, active_sink);
        self.get_process_info()
            .ok_or(AdapterError::Invariant("spawn produced no process info"))
    }
    async fn endpoint_options(
        &self,
        options: SessionSpawnOptions,
    ) -> Result<(SessionSpawnOptions, Option<CliProxyEnv>), AdapterError> {
        let endpoint_model = options
            .model
            .as_deref()
            .map(cliproxy::split_endpoint)
            .and_then(|(endpoint, bare)| endpoint.map(|_| bare.to_string()));
        let mut options = options;
        let proxy_env = match &endpoint_model {
            Some(bare) => {
                options.model = Some(bare.clone());
                Some(cliproxy::resolve_env(None, options.small_fast_model.as_deref(), bare).await?)
            }
            None => None,
        };
        self.shared
            .endpoint
            .store(endpoint_model.is_some(), Ordering::SeqCst);

        Ok((options, proxy_env))
    }
    async fn probe_spawn_options(
        &self,
        mut options: SessionSpawnOptions,
    ) -> Result<(SessionSpawnOptions, String, crate::fork::ResumeTarget, bool), AdapterError> {
        let executable = options
            .executable_path
            .clone()
            .unwrap_or_else(|| "claude".to_string());

        *self.executable.lock_recover() = executable.clone();
        let include_partial = crate::partial_stream::supports_partial_messages(
            &executable,
            self.resolved_path.as_str(),
        )
        .await;
        let resume_target = self.resume_target().await;
        if options.no_persistence != Some(true)
            && !matches!(resume_target, crate::fork::ResumeTarget::Fresh)
            && options
                .model
                .as_deref()
                .is_none_or(|model| model == "default")
        {
            options.model = Some(
                crate::effective_model::required_probe(
                    &executable,
                    self.resolved_path.as_str(),
                    &self.project_path,
                )
                .await?,
            );
        }
        Ok((options, executable, resume_target, include_partial))
    }
    pub(super) fn apply_spawn_tuning(&self, options: &SessionSpawnOptions) {
        *self.applied_effort.lock_recover() = None;
        if let Some(tuning) = &options.tuning {
            let settings = tuning_to_flag_settings(tuning);
            if !settings.is_empty()
                && let Err(error) = self.control.send_with_callback(
                    self.stdin_clone().as_ref(),
                    &json!({ "subtype": "apply_flag_settings", "settings": settings }),
                    Box::new(is_terminal_ctrl),
                    self.effort_recorder(tuning.effort),
                )
            {
                tracing::warn!(session_id = %self.id, %error, "spawn tuning not written");
                *self.applied_effort.lock_recover() = Some(None);
            }
        }

        tracing::debug!(
            session_id = %self.id,
            project_path = %self.project_path,
            resume = self.resume_session_id.is_some(),
            model = options.model.as_deref().unwrap_or("default"),
            permission_mode = ?options.permission_mode,
            "claude session spawned"
        );
    }
}

pub(super) fn build_spawn_command(
    executable: &str,
    args: &[String],
    project_path: &str,
    resolved_path: &str,
    proxy: Option<&CliProxyEnv>,
) -> tokio::process::Command {
    let path = mainframe_runtime::ResolvedPath::from_value(resolved_path);
    let mut cmd = mainframe_runtime::process::cli_command(executable, &path);
    cmd.args(args)
        .current_dir(project_path)
        // Artifacts are off for SDK entrypoints by default; Mainframe renders them.
        .env("CLAUDE_CODE_ARTIFACT", "1")
        // `session_state_changed` is the turn-over signal queued prompts wait for.
        .env("CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS", "1")
        .env("CLAUDE_CODE_EMIT_STOP_HOOK_EVENTS", "1")
        .env_remove("CLAUDECODE");
    if proxy.is_none() {
        cmd.env(
            "CLAUDE_CODE_ENTRYPOINT",
            crate::constants::CLAUDE_ENTRYPOINT,
        );
    }
    if let Some(proxy) = proxy {
        cmd.env("ANTHROPIC_BASE_URL", &proxy.base_url)
            .env("ANTHROPIC_AUTH_TOKEN", &proxy.auth_token)
            .env("ANTHROPIC_DEFAULT_HAIKU_MODEL", &proxy.small_fast_model)
            .env("ANTHROPIC_SMALL_FAST_MODEL", &proxy.small_fast_model)
            .env_remove("ANTHROPIC_API_KEY");
        if let Some(window) = proxy.context_window {
            cmd.env("CLAUDE_CODE_MAX_CONTEXT_TOKENS", window.to_string())
                .env_remove("CLAUDE_CODE_DISABLE_1M_CONTEXT");
        } else {
            cmd.env("CLAUDE_CODE_DISABLE_1M_CONTEXT", "1")
                .env_remove("CLAUDE_CODE_MAX_CONTEXT_TOKENS");
        }
    }
    cmd
}

pub(super) fn build_args(
    options: &SessionSpawnOptions,
    resume: &crate::fork::ResumeTarget,
    include_partial_messages: bool,
) -> (Vec<String>, String) {
    let mut args: Vec<String> = [
        "--output-format",
        "stream-json",
        "--input-format",
        "stream-json",
        "--verbose",
        "--permission-prompt-tool",
        "stdio",
        "--replay-user-messages",
    ]
    .iter()
    .map(|s| s.to_string())
    .collect();
    if include_partial_messages {
        args.push("--include-partial-messages".to_string());
    }

    if let Some(text) = append_system_prompt_text(options) {
        args.push("--append-system-prompt".to_string());
        args.push(text);
    }

    append_resume_args(&mut args, options, resume);
    if let Some(m) = options.model.as_ref().filter(|m| m.as_str() != "default") {
        args.push("--model".to_string());
        args.push(m.clone());
    }
    let base_mode = options
        .permission_mode
        .map(execution_mode_cli)
        .unwrap_or("default")
        .to_string();
    let cli_mode = if options.plan_mode == Some(true) {
        "plan".to_string()
    } else {
        base_mode.clone()
    };
    args.push("--permission-mode".to_string());
    args.push(cli_mode);
    args.push("--allow-dangerously-skip-permissions".to_string());
    args.extend(crate::orchestration_args::orchestration_args(
        options.orchestration_mcp.as_ref(),
    ));
    (args, base_mode)
}

/// The combined `--append-system-prompt` value, or `None` to omit the flag.
///
/// The CLI's `--append-system-prompt` option has no `variadic`/accumulating
/// `argParser` (verified against the installed `@anthropic-ai/claude-code`
/// `cli.js`: `.addOption(new zH("--append-system-prompt <prompt>", …)
/// .argParser(String))`), so passing the flag twice has the second value win,
/// not both — any orchestration text must be joined into the same single
/// value as the user-configured append, never a second flag occurrence.
fn append_system_prompt_text(options: &SessionSpawnOptions) -> Option<String> {
    let mut parts: Vec<&str> = Vec::new();
    if options.system_prompt.as_deref() == Some("enabled") {
        parts.push(MAINFRAME_SYSTEM_PROMPT_APPEND);
    }
    if options.orchestration_mcp.is_some() {
        parts.push(mainframe_orchestration::ORCHESTRATION_SYSTEM_PROMPT);
    }
    (!parts.is_empty()).then(|| parts.join("\n\n"))
}

fn append_resume_args(
    args: &mut Vec<String>,
    options: &SessionSpawnOptions,
    resume: &crate::fork::ResumeTarget,
) {
    let no_persistence = options.no_persistence == Some(true);
    if no_persistence {
        args.push("--no-session-persistence".to_string());
    }
    let resume = if no_persistence {
        &crate::fork::ResumeTarget::Fresh
    } else {
        resume
    };
    match resume {
        crate::fork::ResumeTarget::Own(id) => {
            args.push("--resume".to_string());
            args.push(id.clone());
        }
        crate::fork::ResumeTarget::Fork(path) => {
            args.push("--resume".to_string());
            args.push(path.clone());
            args.push("--fork-session".to_string());
        }
        crate::fork::ResumeTarget::Fresh => {}
    }
}
