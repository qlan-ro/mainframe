use super::*;

/// The config Homebrew ships, trimmed to the blocks that matter. The nested
/// `secret-key` sits between the top-level keys we read.
const SHIPPED: &str = r#"
# Server host/interface to bind to. Default is empty ("") to bind all interfaces.
host: "127.0.0.1"

# Server port
port: 8318

remote-management:
  allow-remote: false
  secret-key: ""

auth-dir: "~/.cli-proxy-api"

# API keys for authentication
api-keys:
  - "shipped"
"#;

#[tokio::test]
async fn discover_reads_the_port_and_the_first_api_key() {
    let nested = "remote-management:\n  secret-key: \"hunter2\"\n  api-keys:\n    - \"nested\"\n";
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("cliproxyapi.conf");
    let path = path.to_str().unwrap();
    assert_eq!(discover(Some(path)).await, None, "no file");
    for (text, expected) in [
        (SHIPPED, Some((8318, "shipped"))),
        (
            "port: 9000\napi-keys:\n  - \"first\"\n  - \"second\"\n",
            Some((9000, "first")),
        ),
        ("api-keys:\n  - key\n", Some((8317, "key"))),
        (
            "port: not-a-number\napi-keys:\n  - key\n",
            Some((8317, "key")),
        ),
        (nested, None),
        ("port: 8317\napi-keys:\nauth-dir: \"~/x\"\n", None),
        ("port: 8317\n", None),
        ("", None),
        ("\u{0}\u{1}not yaml at all", None),
    ] {
        std::fs::write(path, text).unwrap();
        let expected = expected.map(|(port, key)| CliProxyConfig {
            base_url: format!("http://127.0.0.1:{port}"),
            auth_token: key.to_string(),
        });
        assert_eq!(discover(Some(path)).await, expected, "{text}");
    }
    assert_eq!(config_candidates(Some("   ")), config_candidates(None));
}
