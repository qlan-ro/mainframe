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
    #[cfg(target_os = "linux")]
    #[test]
    fn client_builds_without_system_roots() {
        const CHILD: &str = "MAINFRAME_TEST_EMPTY_CA_CHILD";
        if std::env::var_os(CHILD).is_some() {
            super::client().unwrap();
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
}
