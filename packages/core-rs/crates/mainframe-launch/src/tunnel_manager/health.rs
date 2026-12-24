use super::*;

/// One DNS recheck's outcome, bound to the tunnel URL it checked.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DnsRecheck {
    pub url: String,
    pub resolved: bool,
}

impl TunnelManager {
    pub fn get_url(&self, label: &str) -> Option<String> {
        self.tunnels.get(label).map(|t| t.url.clone())
    }

    /// Returns once `label`'s established tunnel was stopped or died; at once
    /// without one.
    pub(crate) async fn closed(&self, label: &str) {
        let process = self.tunnels.get(label).map(|t| t.process.clone());
        if let Some(process) = process {
            process.exited().await;
        }
    }

    /// The last DNS check's outcome for an established tunnel: `None` without
    /// a tunnel or while its first check runs.
    pub fn dns_verified(&self, label: &str) -> Option<bool> {
        self.tunnels.get(label).and_then(|t| t.dns_verified)
    }

    /// Check an established tunnel's hostname once more, record the outcome
    /// and broadcast it as `dns_verified`. `None` when there is no tunnel, or
    /// its first check is still running (that check reports for itself). The
    /// outcome names the URL it is about, so a client can discard a reply for
    /// a tunnel that has since been replaced.
    pub async fn recheck_dns(&self, label: &str) -> Option<DnsRecheck> {
        let url = {
            let tunnel = self.tunnels.get(label)?;
            tunnel.dns_verified?;
            tunnel.url.clone()
        };
        let resolved = (self.dns_lookup)(extract_hostname(&url)).await;
        if !self.record_dns_outcome(label, &url, resolved, None) {
            return None;
        }
        tracing::info!(label, url, resolved, "tunnel DNS rechecked");
        Some(DnsRecheck { url, resolved })
    }

    /// Record a DNS check's outcome on the tunnel it checked and publish it.
    /// `false`, with nothing recorded or published, when another tunnel has
    /// since taken the label (#438).
    ///
    /// The event goes out while the tunnel's entry is still held. A
    /// replacement must take that entry to register and only publishes after,
    /// and a stop must take it to remove the tunnel, so no client can see this
    /// outcome after a replacement's state or a stop. The broadcast is a
    /// non-blocking channel send and must never re-enter this manager.
    pub(super) fn record_dns_outcome(
        &self,
        label: &str,
        url: &str,
        resolved: bool,
        scheme: Option<OriginScheme>,
    ) -> bool {
        let Some(mut tunnel) = self.tunnels.get_mut(label) else {
            return false;
        };
        if tunnel.url != url {
            return false;
        }
        tunnel.ready = true;
        tunnel.dns_verified = Some(resolved);
        self.broadcast(DaemonEvent::TunnelStatus {
            state: TunnelState::DnsVerified,
            label: label.to_string(),
            url: Some(url.to_string()),
            dns_verified: Some(resolved),
            error: None,
            scheme,
        });
        drop(tunnel);
        true
    }

    pub async fn verify(&self, label: &str) -> bool {
        if let Some(cached) = self.verified_at.get(label)
            && cached.checked_at.elapsed() < self.config.verify_cache_ttl
        {
            tracing::debug!(label, reachable = cached.reachable, "verify cache hit");
            return cached.reachable;
        }

        let url = {
            let Some(tunnel) = self.tunnels.get(label) else {
                return false;
            };
            if !tunnel.ready {
                return false;
            }
            tunnel.url.clone()
        };

        let client = match &self.client {
            Ok(client) => client,
            Err(err) => {
                tracing::debug!(label, error = ?err, "verify failed: network error");
                return false;
            }
        };
        match client
            .get(format!("{url}/health"))
            .timeout(self.config.verify_timeout)
            .send()
            .await
        {
            Ok(res) => self.verify_response(label, res).await,
            Err(err) => {
                tracing::debug!(label, error = ?err, "verify failed: network error");
                false
            }
        }
    }

    async fn verify_response(&self, label: &str, res: reqwest::Response) -> bool {
        if !res.status().is_success() {
            tracing::debug!(
                label,
                status = res.status().as_u16(),
                "verify failed: non-200"
            );
            self.verified_at.insert(
                label.to_string(),
                VerifyResult {
                    reachable: false,
                    checked_at: Instant::now(),
                },
            );
            return false;
        }
        match res.json::<HealthBody>().await {
            Ok(body) => {
                let reachable = body.status.as_deref() == Some("ok");
                tracing::debug!(label, reachable, "verify result");
                self.verified_at.insert(
                    label.to_string(),
                    VerifyResult {
                        reachable,
                        checked_at: Instant::now(),
                    },
                );
                reachable
            }
            // Non-JSON body → false, and (unlike the non-200 path) no cache
            // write.
            Err(err) => {
                tracing::debug!(label, error = ?err, "verify failed: network error");
                false
            }
        }
    }

    /// Poll DNS (system resolution unless a test replaced it) until the
    /// tunnel hostname resolves. Returns `true` on
    /// resolution, `false` on timeout.
    pub(super) async fn wait_for_dns(&self, url: &str) -> bool {
        let hostname = extract_hostname(url);
        let start = Instant::now();
        loop {
            if start.elapsed() > self.config.dns_timeout {
                return false;
            }
            if (self.dns_lookup)(hostname.clone()).await {
                return true;
            }
            sleep(self.config.dns_poll).await;
        }
    }

    pub(super) fn broadcast(&self, event: DaemonEvent) {
        (self.broadcast)(event);
    }
}
