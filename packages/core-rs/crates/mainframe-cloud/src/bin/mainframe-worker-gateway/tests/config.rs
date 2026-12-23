use std::collections::HashMap;

use crate::config::{Config, ConfigError};

fn valid() -> HashMap<&'static str, &'static str> {
    HashMap::from([
        ("MAINFRAME_WORKER_PROJECT_ID", "project_1"),
        ("MAINFRAME_WORKER_ID", "worker_1"),
        ("MAINFRAME_WORKSPACE_ID", "workspace_1"),
        ("MAINFRAME_CLOUD_URL", "https://cloud.example/base"),
        ("MAINFRAME_WORKER_DAEMON_PORT", "4100"),
        ("MAINFRAME_GATEWAY_PORT", "4200"),
    ])
}

fn parse(env: &HashMap<&'static str, &'static str>) -> Result<Config, ConfigError> {
    Config::parse(|name| env.get(name).map(|value| (*value).to_owned()))
}

#[test]
fn reads_a_complete_operator_config() {
    let config = parse(&valid()).unwrap();
    assert_eq!(
        config.check_url.as_str(),
        "https://cloud.example/base/v1/worker-access/check"
    );
    assert_eq!((config.daemon_port, config.gateway_port), (4100, 4200));
}

/// The daemon and the shared bot take a loopback Cloud too, for a local test service.
#[test]
fn takes_plain_http_only_from_this_machine() {
    let mut env = valid();
    env.insert("MAINFRAME_CLOUD_URL", "http://127.0.0.1:4300");
    assert_eq!(
        parse(&env).unwrap().check_url.as_str(),
        "http://127.0.0.1:4300/v1/worker-access/check"
    );
}

#[rustfmt::skip]
const BROKEN: [(&str, Option<&str>); 12] = [
    ("MAINFRAME_WORKER_PROJECT_ID", None),
    ("MAINFRAME_WORKER_ID", Some("")),
    ("MAINFRAME_WORKSPACE_ID", Some("../w")),
    ("MAINFRAME_CLOUD_URL", Some("http://cloud.example")),
    ("MAINFRAME_CLOUD_URL", Some("http://127.0.0.1.cloud.example")),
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
    for (name, value) in BROKEN {
        let mut env = valid();
        match value {
            Some(value) => env.insert(name, value),
            None => env.remove(name),
        };
        let error = parse(&env).err();
        assert_eq!(error, Some(ConfigError(name)), "{name}={value:?}");
    }
}
