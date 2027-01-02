use super::*;

impl TunnelManager {
    /// Extract a `https://<label>.trycloudflare.com` URL from a log line, or
    /// `None`. Mirrors `/https:\/\/[a-z0-9-]+\.trycloudflare\.com/` — the label
    /// class is `[a-z0-9-]` (no `.`), so it stops at the first dot.
    pub(crate) fn parse_url(line: &str) -> Option<String> {
        let mut search_from = 0;
        while let Some(rel) = line[search_from..].find("https://") {
            let start = search_from + rel;
            let after = &line[start + "https://".len()..];
            let label_len: usize = after
                .chars()
                .take_while(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == '-')
                .map(char::len_utf8)
                .sum();
            if label_len > 0 {
                let rest = &after[label_len..];
                if rest.starts_with(".trycloudflare.com") {
                    let label = &after[..label_len];
                    return Some(format!("https://{label}.trycloudflare.com"));
                }
            }
            search_from = start + "https://".len();
        }
        None
    }

    pub async fn start(
        &self,
        port: u16,
        label: &str,
        options: Option<TunnelStartOptions>,
    ) -> Result<String, TunnelStartError> {
        let options = options.unwrap_or_default();
        self.check_origin(port, label, &options).await?;

        // Stop any existing tunnel for this label to prevent leaks.
        self.stop(label).await;

        let gate = self.spawn_gate.lock().await;
        if *gate {
            return Err(TunnelStartError::ShuttingDown);
        }

        let is_named = options.token.is_some();
        let scheme = (!is_named).then_some(options.origin);

        self.broadcast(DaemonEvent::TunnelStatus {
            state: TunnelState::Starting,
            label: label.to_string(),
            url: None,
            dns_verified: None,
            error: None,
            scheme,
        });

        let mut child = self.spawn_tunnel(port, label, &options)?;
        let (pumps, mut lines) = pump_output_lines(&mut child);
        // Tracked in `live` (and its reap pid recorded) BEFORE the start window,
        // so a shutdown or crash during it can reap the child (see stop_all).
        let process = self.watch_child(child, label);
        drop(gate);
        let mut guard = StartGuard {
            tunnels: &self.tunnels,
            label,
            process: &process,
            armed: true,
        };

        let initial_url = if is_named { options.url.clone() } else { None };
        let url = self
            .wait_for_registration(label, is_named, initial_url, &process, &mut lines)
            .await?;
        // The pumps keep draining the pipes; only the forwarding stops.
        drop(lines);

        self.register_connected(label, port, &url, &process, scheme);

        self.verify_started_tunnel(label, &url, &process, scheme)
            .await?;
        guard.armed = false;
        self.spawn_exit_watcher(label.to_string(), process.clone(), pumps);
        Ok(url)
    }
    fn spawn_tunnel(
        &self,
        port: u16,
        label: &str,
        options: &TunnelStartOptions,
    ) -> Result<Child, TunnelStartError> {
        let args = match &options.token {
            Some(_) => vec!["tunnel".to_string(), "run".to_string()],
            None => quick_tunnel_args(port, options.origin),
        };

        let mut command = build_cloudflared_command(
            &self.config.cloudflared_bin,
            &args,
            self.resolved_path
                .as_ref()
                .map(mainframe_runtime::ResolvedPath::as_str),
        );
        if let Some(token) = &options.token {
            // Every user of this computer can read a program's arguments.
            command.env("TUNNEL_TOKEN", token);
        }
        command.spawn().map_err(|err| {
            let error = TunnelStartError::spawn(err);
            self.broadcast(DaemonEvent::TunnelStatus {
                state: TunnelState::Error,
                label: label.to_string(),
                url: None,
                dns_verified: None,
                error: Some(error.to_string()),
                scheme: None,
            });
            error
        })
    }

    async fn wait_for_registration(
        &self,
        label: &str,
        is_named: bool,
        initial_url: Option<String>,
        process: &process::TunnelProcess,
        lines: &mut mpsc::UnboundedReceiver<String>,
    ) -> Result<String, TunnelStartError> {
        let mut pending_url = initial_url;
        let mut registered = false;

        let start_deadline = sleep(self.config.start_timeout);
        tokio::pin!(start_deadline);

        // Step 1: wait for URL + registration (or timeout / early exit).
        loop {
            if registered && let Some(url) = pending_url.take() {
                return Ok(url);
            }
            tokio::select! {
                // `None` once both pipes closed; the exit arm then ends the wait.
                Some(line) = lines.recv() => {
                    if let Some(address) = usage::parse_metrics_address(&line) {
                        process.metrics.get_or_init(|| address);
                    }
                    self.scan_line(&line, is_named, label, &mut pending_url, &mut registered);
                }
                () = &mut start_deadline => {
                    process.terminate(self.config.stop_grace).await;
                    let error = TunnelStartError::Timeout {
                        label: label.to_string(),
                        ms: self.config.start_timeout.as_millis(),
                    };
                    self.broadcast(DaemonEvent::TunnelStatus {
                        state: TunnelState::Error,
                        label: label.to_string(),
                        url: None,
                        dns_verified: None,
                        error: Some(error.to_string()),
                        scheme: None,
                    });
                    return Err(error);
                }
                exit = process.exited() => {
                    return Err(self.on_exit_before_ready(label, exit));
                }
            }
        }
    }

    fn register_connected(
        &self,
        label: &str,
        port: u16,
        url: &str,
        process: &process::TunnelProcess,
        scheme: Option<OriginScheme>,
    ) {
        // Step 2: connected. Register the tunnel, then wait for DNS while still
        // watching for an early exit (which fails the start).
        self.tunnels.insert(
            label.to_string(),
            ManagedTunnel {
                process: process.clone(),
                url: url.to_string(),
                ready: false,
                dns_verified: None,
            },
        );
        tracing::info!(
            label,
            url,
            port,
            "tunnel connected, waiting for DNS propagation…"
        );
        self.broadcast(DaemonEvent::TunnelStatus {
            state: TunnelState::Ready,
            label: label.to_string(),
            url: Some(url.to_string()),
            dns_verified: Some(false),
            error: None,
            scheme,
        });
    }
    async fn verify_started_tunnel(
        &self,
        label: &str,
        url: &str,
        process: &process::TunnelProcess,
        scheme: Option<OriginScheme>,
    ) -> Result<(), TunnelStartError> {
        tokio::select! {
            dns_ok = self.wait_for_dns(url) => {
                // A check that outlived its tunnel says nothing about the
                // replacement, which runs its own.
                if !self.record_dns_outcome(label, url, dns_ok, scheme) {
                    tracing::info!(label, url, "tunnel replaced during its DNS check; outcome dropped");
                } else if dns_ok {
                    tracing::info!(label, url, "tunnel ready (DNS verified)");
                } else {
                    tracing::warn!(label, url, "tunnel DNS verification timed out, emitting anyway");
                }
                Ok(())
            }
            exit = process.exited() => Err(self.on_exit_before_ready(label, exit)),
        }
    }
}
