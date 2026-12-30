use super::*;
impl CodexSession {
    pub(super) async fn spawn_inner(
        &self,
        options: Option<SessionSpawnOptions>,
        sink: Option<Arc<dyn SessionSink>>,
        opening: bool,
    ) -> Result<AdapterProcess, AdapterError> {
        let (options, sink) = self.configure_spawn(options, sink);
        if std::fs::metadata(&self.project_path).is_err() {
            return Err(AdapterError::ProjectDirMissing(self.project_path.clone()));
        }

        let others = self.servers_to_switch_off(&options).await?;
        let child = self.spawn_process(&options, &others)?;
        let approval = Arc::new(ApprovalHandler::new(sink.clone()));
        *self.approval_handler.lock_recover() = Some(approval.clone());

        let handlers = self.build_handlers(approval);
        self.touch_activity();
        let client = Arc::new(JsonRpcClient::new(child, handlers));
        if opening {
            self.initialize_opened_thread(&client, &*sink).await?;
            *self.client.lock_recover() = Some(client.clone());
        } else {
            *self.client.lock_recover() = Some(client.clone());
            self.initialize_client(&client, &*sink).await?;
        }

        tracing::info!(
            session_id = %self.id,
            project_path = %self.project_path,
            resume = self.resume_thread_id.is_some(),
            "codex session spawned"
        );
        // #772: `self.id` is a local nanoid placeholder, never a real native
        // session id. A fresh chat has no stored id yet, so reporting it here
        // is harmless — `ensure_thread`'s real id just rebinds this same
        // still-empty segment in place (chat_segments::RecordOutcome::Rebound)
        // once the first turn starts. Resuming a chat is different: the real
        // thread id is already on file, so reporting the placeholder here
        // would make `record_native_id` see it as a differing id on a segment
        // that *has* run turns, opening a spurious `context_reset` — an extra
        // segment and a false "context reset" divider on every respawn (idle
        // exit, daemon restart). Skip it: `ensure_thread` reports the
        // resumed thread's real id once a turn actually starts.
        if self.resume_thread_id.is_none() {
            sink.on_init(&self.id);
        }

        self.get_process_info()
            .ok_or(AdapterError::Invariant("no process info"))
    }
    async fn initialize_opened_thread(
        &self,
        client: &Arc<JsonRpcClient>,
        sink: &dyn SessionSink,
    ) -> Result<(), AdapterError> {
        self.initialize_client(client, sink).await?;
        self.resume_opened_thread(client)
            .await
            .inspect_err(|_| client.close())
    }

    fn configure_spawn(
        &self,
        options: Option<SessionSpawnOptions>,
        sink: Option<Arc<dyn SessionSink>>,
    ) -> (SessionSpawnOptions, Arc<dyn SessionSink>) {
        let options = options.unwrap_or(SessionSpawnOptions {
            model: None,
            permission_mode: None,
            plan_mode: None,
            executable_path: None,
            system_prompt: None,
            tuning: None,
            small_fast_model: None,
            default_model: None,
            no_persistence: None,
            orchestration_mcp: None,
            read_only: false,
        });
        let sink = sink.unwrap_or_else(null_sink);
        *self.sink.lock_recover() = sink.clone();
        {
            let mut cfg = self.config.lock_recover();
            cfg.model = model::explicit_model(options.model.as_deref());
            cfg.permission_mode = options.permission_mode.unwrap_or(ExecutionMode::Default);
            cfg.plan_mode = options.plan_mode.unwrap_or(false) && !options.read_only;
            cfg.tuning = options.tuning.clone();
            cfg.no_persistence = options.no_persistence.unwrap_or(false);
            let launch = options.orchestration_mcp.as_ref();
            cfg.orchestration_prompt = launch.map(|l| l.system_prompt.clone());
            cfg.read_only = options.read_only;
            cfg.only_these_tools = launch.is_some_and(|l| l.only_these_tools);
        }

        (options, sink)
    }

    async fn initialize_client(
        &self,
        client: &JsonRpcClient,
        sink: &dyn SessionSink,
    ) -> Result<(), AdapterError> {
        // A failed handshake closes the client either way: a server that
        // rejected `initialize` may still be alive reading stdin, and leaving
        // it installed would report the session as spawned.
        let error = match tokio::time::timeout(
            Duration::from_millis(HANDSHAKE_TIMEOUT_MS),
            client.request("initialize", Some(initialize_params(true))),
        )
        .await
        {
            Ok(Ok(_)) => {
                client.notify("initialized", None);
                *self.status.lock_recover() = AdapterProcessStatus::Ready;
                return Ok(());
            }
            Ok(Err(error)) => {
                // The server's message is free text; the caller gets it, the log does not.
                tracing::error!(session_id = %self.id, "codex handshake rejected");
                error.into()
            }
            Err(_) => {
                tracing::error!(session_id = %self.id, "codex handshake timeout");
                sink.on_error(AdapterError::Timeout("handshake timeout"));
                AdapterError::Timeout("handshake timeout")
            }
        };
        client.close();
        Err(error)
    }

    /// Empty for a session that keeps the person's MCP servers.
    async fn servers_to_switch_off(
        &self,
        options: &SessionSpawnOptions,
    ) -> Result<Vec<String>, AdapterError> {
        let launch = options.orchestration_mcp.as_ref();
        if !options.read_only && !launch.is_some_and(|launch| launch.only_these_tools) {
            return Ok(Vec::new());
        }
        crate::only_these_tools::other_servers(
            executable(options),
            Path::new(&self.project_path),
            self.resolved_path.as_str(),
            self.codex_home.as_deref(),
        )
        .await
    }

    fn spawn_process(
        &self,
        options: &SessionSpawnOptions,
        other_servers: &[String],
    ) -> Result<tokio::process::Child, AdapterError> {
        let executable = executable(options);
        *self.history_executable.lock_recover() = Some(executable.to_owned());
        let mut cmd = build_app_server_command(
            executable,
            Some(Path::new(&self.project_path)),
            self.resolved_path.as_str(),
            self.codex_home.as_deref(),
        );
        if options.read_only {
            crate::only_these_tools::keep_to_reading(&mut cmd, other_servers);
        }
        crate::orchestration_args::apply_orchestration(
            &mut cmd,
            options.orchestration_mcp.as_ref(),
            other_servers,
        );
        let child = cmd
            .spawn()
            .map_err(|error| AdapterError::cli_spawn("Codex", error))?;
        self.pid
            .store(child.id().map(|p| p as i64).unwrap_or(0), Ordering::SeqCst);
        *self.status.lock_recover() = AdapterProcessStatus::Starting;

        Ok(child)
    }
}

fn executable(options: &SessionSpawnOptions) -> &str {
    options.executable_path.as_deref().unwrap_or("codex")
}

pub(super) fn initialize_params(with_capabilities: bool) -> Value {
    let mut m = Map::new();
    m.insert(
        "clientInfo".into(),
        json!({ "name": "mainframe", "title": "Mainframe", "version": "1.0.0" }),
    );
    if with_capabilities {
        m.insert("capabilities".into(), json!({ "experimentalApi": true }));
    }
    Value::Object(m)
}

pub(crate) fn build_app_server_command(
    executable: &str,
    cwd: Option<&Path>,
    path: &str,
    codex_home: Option<&Path>,
) -> tokio::process::Command {
    let path = mainframe_runtime::ResolvedPath::from_value(path);
    let mut cmd = mainframe_runtime::process::cli_command(executable, &path);
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    cmd.process_group(0);
    cmd.arg("app-server");
    crate::home::apply_home(&mut cmd, codex_home);
    if let Some(cwd) = cwd {
        cmd.current_dir(cwd);
    }
    cmd
}

pub(crate) async fn spawn_temp_app_server(
    executable: &str,
    cwd: Option<&Path>,
    with_capabilities: bool,
    path: &str,
    codex_home: Option<&Path>,
) -> Result<Arc<JsonRpcClient>, AdapterError> {
    let mut cmd = build_app_server_command(executable, cwd, path, codex_home);
    let child = cmd.spawn()?;
    let client = Arc::new(JsonRpcClient::new(
        child,
        JsonRpcHandlers {
            on_activity: Box::new(|| {}),
            on_notification: Box::new(|_, _| {}),
            on_request: Box::new(|_, _, _| {}),
            on_error: Box::new(|_| {}),
            on_exit: Box::new(|_| {}),
        },
    ));
    client
        .request("initialize", Some(initialize_params(with_capabilities)))
        .await
        .map_err(AdapterError::from)?;
    client.notify("initialized", None);
    Ok(client)
}
