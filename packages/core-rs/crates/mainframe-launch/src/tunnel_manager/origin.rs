//! The pre-launch check for an HTTPS dev server (#438).
//!
//! cloudflared verifies an HTTPS origin's certificate against the operating
//! system's trust store, and certificate checks stay on: turning them off
//! would let whatever answers on the port, with any certificate, be exposed.
//! A dev server whose certificate this machine does not trust would therefore
//! fail every request through the tunnel. This check makes the same decision
//! before anything launches, so the start is refused with a reason instead.

use std::time::Duration;

use super::*;

/// Checks that an HTTPS origin on `localhost:{port}` presents a certificate
/// this machine trusts. `Err` carries the reason shown to the user. A seam so
/// tests can accept or refuse without a real TLS server.
pub type OriginCheckFn = Arc<dyn Fn(u16) -> BoxFuture<'static, Result<(), String>> + Send + Sync>;

const ORIGIN_CHECK_TIMEOUT: Duration = Duration::from_secs(5);

pub(super) fn system_origin_check() -> OriginCheckFn {
    Arc::new(|port| Box::pin(check_https_origin(port)))
}

impl TunnelManager {
    /// Replace the HTTPS origin check (a test seam).
    #[must_use]
    pub fn with_origin_check(mut self, check: OriginCheckFn) -> Self {
        self.origin_check = check;
        self
    }

    /// Refuse an HTTPS origin the tunnel could not verify, broadcasting the
    /// refusal as the label's error status like any other failed start.
    pub(super) async fn check_origin(
        &self,
        port: u16,
        label: &str,
        options: &TunnelStartOptions,
    ) -> Result<(), TunnelStartError> {
        if options.token.is_some() || options.origin != OriginScheme::Https {
            return Ok(());
        }
        let Err(reason) = (self.origin_check)(port).await else {
            return Ok(());
        };
        let error = TunnelStartError::OriginRejected { port, reason };
        self.broadcast(DaemonEvent::TunnelStatus {
            state: TunnelState::Error,
            label: label.to_string(),
            url: None,
            dns_verified: None,
            error: Some(error.to_string()),
            scheme: Some(OriginScheme::Https),
        });
        Err(error)
    }
}

/// One verified request to `https://localhost:{port}/`. Any HTTP answer means
/// the TLS handshake, and so the certificate check, succeeded.
async fn check_https_origin(port: u16) -> Result<(), String> {
    let client = origin_client()
        .map_err(|error| format!("Couldn’t check the HTTPS dev server on port {port}: {error}"))?;
    match client
        .get(format!("https://localhost:{port}/"))
        .timeout(ORIGIN_CHECK_TIMEOUT)
        .send()
        .await
    {
        Ok(_) => Ok(()),
        Err(error) if is_refused(&error) => Err(format!(
            "Nothing is serving HTTPS on port {port}, so its certificate can’t be checked"
        )),
        Err(error) if error.is_timeout() => Err(format!(
            "The HTTPS dev server on port {port} didn’t answer within {} seconds",
            ORIGIN_CHECK_TIMEOUT.as_secs()
        )),
        Err(error) => {
            tracing::info!(port, error = ?error, "HTTPS origin refused before launch");
            Err(format!(
                "The dev server on port {port} doesn’t present an HTTPS certificate this machine trusts, \
                 so the tunnel would refuse it. Use a locally trusted certificate (for example from mkcert) \
                 or serve it over HTTP."
            ))
        }
    }
}

/// A client that trusts the operating system's roots, as cloudflared does,
/// besides the built-in public ones. No redirects: the first answer decides.
fn origin_client() -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none());
    let native = rustls_native_certs::load_native_certs();
    for error in &native.errors {
        tracing::debug!(%error, "skipping an unreadable OS root certificate");
    }
    for cert in native.certs {
        match reqwest::Certificate::from_der(cert.as_ref()) {
            Ok(cert) => builder = builder.add_root_certificate(cert),
            Err(error) => tracing::debug!(%error, "skipping an unusable OS root certificate"),
        }
    }
    builder.build().map_err(|error| error.to_string())
}

fn is_refused(error: &reqwest::Error) -> bool {
    let mut source = std::error::Error::source(error);
    while let Some(cause) = source {
        if let Some(io) = cause.downcast_ref::<std::io::Error>()
            && io.kind() == std::io::ErrorKind::ConnectionRefused
        {
            return true;
        }
        source = cause.source();
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::AsyncWriteExt;

    #[test]
    fn an_https_quick_tunnel_keeps_certificate_checks_on() {
        assert_eq!(
            quick_tunnel_args(8443, OriginScheme::Https),
            vec!["tunnel", "--url", "https://localhost:8443"]
        );
    }

    #[tokio::test]
    async fn a_port_with_nothing_listening_is_refused() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        drop(listener);

        let reason = check_https_origin(port).await.unwrap_err();

        assert!(
            reason.starts_with("Nothing is serving HTTPS on port"),
            "{reason}"
        );
    }

    /// A plain-text server fails the handshake the same way an untrusted
    /// certificate does: the check never gets a verified answer.
    #[tokio::test]
    async fn a_server_without_a_trusted_certificate_is_refused() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let _ = socket
                    .write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 0\r\n\r\n")
                    .await;
            }
        });

        let reason = check_https_origin(port).await.unwrap_err();

        assert!(
            reason.contains("doesn’t present an HTTPS certificate this machine trusts"),
            "{reason}"
        );
        server.abort();
    }
}
