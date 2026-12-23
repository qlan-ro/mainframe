use std::collections::HashMap;
use std::os::unix::fs::PermissionsExt;

use crate::config::{Config, ConfigError};

type Env = HashMap<&'static str, String>;

fn valid(dir: &tempfile::TempDir) -> Env {
    let key = dir.path().join("gateway.key");
    std::fs::write(&key, "ab".repeat(32)).unwrap();
    std::fs::set_permissions(&key, std::fs::Permissions::from_mode(0o600)).unwrap();
    let key = key.display().to_string();
    let vars = [
        ("MAINFRAME_GATEWAY_KEY_FILE", key.as_str()),
        ("MAINFRAME_WORKER_PROJECT_ID", "project_1"),
        ("MAINFRAME_WORKER_ID", "worker_1"),
        ("MAINFRAME_WORKSPACE_ID", "workspace_1"),
        ("MAINFRAME_CLOUD_URL", "https://cloud.example/base"),
        ("MAINFRAME_WORKER_DAEMON_PORT", "4100"),
        ("MAINFRAME_GATEWAY_PORT", "4200"),
    ];
    vars.map(|(name, value)| (name, value.to_owned())).into()
}

fn parse(env: &Env) -> Result<Config, ConfigError> {
    Config::parse(|name| env.get(name).cloned())
}

#[test]
fn reads_a_complete_operator_config() {
    let dir = tempfile::tempdir().unwrap();
    let config = parse(&valid(&dir)).unwrap();
    assert_eq!(
        config.check_url.as_str(),
        "https://cloud.example/base/v1/worker-access/check"
    );
    assert_eq!((config.daemon_port, config.gateway_port), (4100, 4200));
}

#[rustfmt::skip]
const BROKEN: [(&str, Option<&str>); 13] = [
    ("MAINFRAME_GATEWAY_KEY_FILE", None),
    ("MAINFRAME_GATEWAY_KEY_FILE", Some("/nonexistent/gateway.key")),
    ("MAINFRAME_WORKER_PROJECT_ID", None),
    ("MAINFRAME_WORKER_ID", Some("")),
    ("MAINFRAME_WORKSPACE_ID", Some("../w")),
    ("MAINFRAME_CLOUD_URL", Some("http://cloud.example")),
    ("MAINFRAME_CLOUD_URL", Some("https://user:pw@cloud.example")),
    ("MAINFRAME_CLOUD_URL", Some("https://cloud.example/?a=1")),
    ("MAINFRAME_CLOUD_URL", Some("not a url")),
    ("MAINFRAME_WORKER_DAEMON_PORT", Some("0")),
    ("MAINFRAME_WORKER_DAEMON_PORT", Some("70000")),
    ("MAINFRAME_GATEWAY_PORT", None),
    ("MAINFRAME_GATEWAY_PORT", Some("4100")),
];

#[test]
fn refuses_to_start_when_misconfigured() {
    let dir = tempfile::tempdir().unwrap();
    for (name, value) in BROKEN {
        let mut env = valid(&dir);
        match value {
            Some(value) => env.insert(name, value.to_owned()),
            None => env.remove(name),
        };
        let error = parse(&env).err();
        assert_eq!(error, Some(ConfigError(name)), "{name}={value:?}");
    }
}
