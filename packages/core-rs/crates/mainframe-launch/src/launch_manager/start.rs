use super::address::AddressWatch;
use super::*;
use mainframe_runtime::process::identity::{self, Inspection};

/// A supervised launch child whose pid is not recorded yet.
struct Spawned {
    inner: Arc<Inner>,
    /// The pid and its start time, read while the child was still unreaped.
    identity: Option<(u32, Inspection)>,
    status: Arc<Mutex<LaunchProcessStatus>>,
    executable: String,
    /// Fired once the pid is recorded; the exit watcher forgets it only then.
    recorded_tx: oneshot::Sender<()>,
}

impl LaunchManager {
    pub async fn start(&self, config: &LaunchConfiguration) -> Result<(), LaunchError> {
        self.start_for(config, false).await
    }

    /// `unsent_session` says a session not sent yet asks for the start.
    pub async fn start_for(
        &self,
        config: &LaunchConfiguration,
        unsent_session: bool,
    ) -> Result<(), LaunchError> {
        let inner = &self.inner;
        let name = &config.name;
        if !self.wait_previous(name).await {
            return Ok(());
        }
        self.port_free(config).await?;
        let gate = self.spawn_gate.lock().await;
        if *gate {
            return Err(LaunchError::ShuttingDown);
        }
        if inner.processes.contains_key(name) {
            tracing::warn!(name, "concurrent start already registered a process");
            return Ok(());
        }
        let generation = inner.state.begin_run(name);
        inner.emit_status(name, LaunchProcessStatus::Starting);
        let (executable, command) = self.command(config);
        let child = match pty::Terminal::spawn(command) {
            Ok(child) => child,
            Err(error) => {
                drop(gate);
                let reason = inner.spawn_error(config, &error);
                inner.explain(name, generation, format!("{reason}\n"));
                return Err(self.spawn_failed(name, error).await);
            }
        };
        let spawned = self.register(child, config, generation, executable);
        self.note_start(name, unsent_session);
        drop(gate);
        // A task, so a caller that stops waiting (a dropped HTTP request)
        // cannot leave the child unrecorded, `starting` forever, or without
        // its preview tunnel.
        if let Err(error) = tokio::spawn(settle(spawned, config.clone())).await {
            tracing::warn!(name, %error, "launch start task failed");
        }
        Ok(())
    }

    /// Wait for the previous run of `name` to be gone: a stop in flight until
    /// its whole group exited, a failed process until its leader is reaped.
    /// `false` when a run is still going (checked after the stop, so a start
    /// queued behind another start sees its run), or did not go in time.
    async fn wait_previous(&self, name: &str) -> bool {
        let teardown = self.inner.timings.stop_grace * 2 + Duration::from_secs(5);
        let previous_gone = async {
            let lock = self.inner.stop_lock(name);
            drop(lock.lock().await);
            let previous = self
                .inner
                .processes
                .get(name)
                .map(|managed| (*managed.status.lock_recover(), managed.exit_rx.clone()));
            let Some((status, mut exit_rx)) = previous else {
                return true;
            };
            if !matches!(
                status,
                LaunchProcessStatus::Stopped | LaunchProcessStatus::Failed
            ) {
                tracing::warn!(name, "process already running, skipping start");
                return false;
            }
            wait_until_exited(&mut exit_rx).await;
            true
        };
        tokio::time::timeout(teardown, previous_gone)
            .await
            .unwrap_or_else(|_| {
                tracing::warn!(
                    name,
                    "previous process did not exit after SIGKILL, skipping start"
                );
                false
            })
    }

    fn command(&self, config: &LaunchConfiguration) -> (String, Command) {
        let inner = &self.inner;
        let executable = if config.runtime_executable.starts_with("./")
            || config.runtime_executable.starts_with("../")
        {
            lexical_resolve(&inner.project_path, &config.runtime_executable)
        } else {
            config.runtime_executable.clone()
        };
        let mut env = compose_launch_env(
            std::env::vars().collect(),
            inner
                .resolved_path
                .as_ref()
                .map(mainframe_runtime::ResolvedPath::as_str),
        );
        if let Some(port) = config.port {
            env.insert("PORT".to_string(), port.to_string());
        }
        env.insert("TERM".into(), "xterm-256color".into());
        if let Some(config_env) = &config.env {
            env.extend(config_env.clone());
        }
        let project = std::path::Path::new(&inner.project_path);
        let below = config.source.as_ref().and_then(|s| s.folder.as_deref());
        let folder = below.map_or_else(|| project.to_path_buf(), |below| project.join(below));
        let command = Command::new(&executable)
            .args(&config.runtime_args)
            .current_dir(folder)
            .env_clear()
            .envs(&env);
        (executable, command)
    }

    async fn spawn_failed(&self, name: &str, error: std::io::Error) -> LaunchError {
        tracing::warn!(name, code = ?error.kind(), message = %error, "process error");
        self.inner
            .state
            .set_status(name, LaunchProcessStatus::Failed);
        self.inner.emit_status(name, LaunchProcessStatus::Failed);
        self.inner.stop_preview(name).await;
        LaunchError::Spawn {
            name: name.to_string(),
            source: error,
        }
    }

    /// Publish the child in the process map, drain its output and hand it to
    /// its exit watcher. Call under the spawn gate.
    fn register(
        &self,
        (child, terminal, output): (
            tokio::process::Child,
            pty::Terminal,
            pty_process::OwnedReadPty,
        ),
        config: &LaunchConfiguration,
        generation: u64,
        executable: String,
    ) -> Spawned {
        let inner = &self.inner;
        let name = &config.name;
        let pid = child.id();
        tracing::info!(name, ?pid, port = ?config.port, "launch process spawned");
        let status = Arc::new(Mutex::new(LaunchProcessStatus::Starting));
        let identity = pid.map(|pid| (pid, identity::inspect(pid)));
        let (exit_tx, exit_rx) = watch::channel(false);
        inner.processes.insert(
            name.clone(),
            ManagedProcess {
                terminal: terminal.clone(),
                status: status.clone(),
                pid,
                exit_rx,
            },
        );
        let pump = pump_output(
            output,
            inner.clone(),
            name.clone(),
            generation,
            config.source.is_some().then(AddressWatch::default),
        );
        let (recorded_tx, recorded) = oneshot::channel();
        tokio::spawn(wait_for_exit_task(
            child,
            ExitWatch {
                inner: inner.clone(),
                spawn_gate: self.spawn_gate.clone(),
                name: name.clone(),
                generation,
                pid,
                terminal,
                status: status.clone(),
                exit_tx,
                recorded,
            },
            pump,
        ));
        Spawned {
            inner: inner.clone(),
            identity,
            status,
            executable,
            recorded_tx,
        }
    }
}

/// Record the pid, wait for the port and start the preview tunnel.
async fn settle(spawned: Spawned, config: LaunchConfiguration) {
    let Spawned {
        inner,
        identity,
        status,
        executable,
        recorded_tx,
    } = spawned;
    inner
        .record_spawn(&config.name, identity, &executable)
        .await;
    let _ = recorded_tx.send(()); /* expected: Err when the watcher already ended */
    let port = tcp_port(&config);
    let running = inner.ready(&config.name, port, &status).await;
    // A process stopped or failed while its port was awaited gets no tunnel.
    if running
        && config.preview == Some(true)
        && let Some(port) = port
    {
        inner.start_preview(&config.name, port, status);
    }
}
