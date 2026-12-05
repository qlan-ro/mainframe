/// Shared baseline: reqwest defaults, with no total timeout or User-Agent.
/// Callers retain protocol-specific headers and request deadlines; downloads
/// and device polling must not inherit an arbitrary global deadline.
pub fn builder() -> reqwest::ClientBuilder {
    let builder = reqwest::Client::builder();
    // Minimal Linux installations may have no system CA bundle.
    #[cfg(target_os = "linux")]
    let builder = builder.tls_certs_merge(
        webpki_root_certs::TLS_SERVER_ROOT_CERTS
            .iter()
            .filter_map(|cert| reqwest::Certificate::from_der(cert).ok()),
    );
    builder
}

pub fn client() -> Result<reqwest::Client, reqwest::Error> {
    builder().build()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "linux")]
    #[test]
    fn client_builds_without_system_roots() {
        const CHILD: &str = "MAINFRAME_TEST_EMPTY_CA_CHILD";
        if std::env::var_os(CHILD).is_some() {
            client().unwrap();
            return;
        }

        let empty = tempfile::tempdir().unwrap();
        let status = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "http::tests::client_builds_without_system_roots"])
            .env(CHILD, "1")
            .env("SSL_CERT_FILE", empty.path().join("missing.pem"))
            .env("SSL_CERT_DIR", empty.path())
            .status()
            .unwrap();
        assert!(status.success());
    }

    #[tokio::test]
    async fn default_headers_and_explicit_policy_are_preserved() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let mut requests = Vec::new();
            for _ in 0..2 {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut bytes = [0; 2048];
                let count = stream.read(&mut bytes).await.unwrap();
                requests.push(String::from_utf8_lossy(&bytes[..count]).to_lowercase());
                stream
                    .write_all(
                        b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok",
                    )
                    .await
                    .unwrap();
            }
            requests
        });
        let url = format!("http://{address}/");
        assert_eq!(
            client()
                .unwrap()
                .get(&url)
                .send()
                .await
                .unwrap()
                .text()
                .await
                .unwrap(),
            "ok"
        );
        builder()
            .user_agent("test-agent")
            .timeout(std::time::Duration::from_secs(1))
            .build()
            .unwrap()
            .get(&url)
            .send()
            .await
            .unwrap();
        let requests = server.await.unwrap();
        assert!(!requests[0].contains("user-agent:"));
        assert!(requests[1].contains("user-agent: test-agent\r\n"));
    }
}
