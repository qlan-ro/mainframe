use crate::config::*;
use mainframe_cloud::StorageLimits;
use std::collections::HashMap;
use tempfile::TempDir;

fn valid(directory: &TempDir) -> HashMap<&'static str, String> {
    let database = directory.path().join("cloud.db").display().to_string();
    HashMap::from([
        (DATABASE, database),
        (PORT, "8080".into()),
        (PUBLIC_URL, "https://cloud.example.com".into()),
        (ORIGINS, "tauri://localhost, http://tauri.localhost".into()),
        (CLIENT_ID, "Iv1.0123abcdef".into()),
        (PROXIES, "10.0.1.0/24".into()),
    ])
}

fn parse(values: &HashMap<&'static str, String>) -> Result<Config, Vec<Problem>> {
    Config::parse(|name| values.get(name).cloned())
}

fn rejects(variable: &'static str, value: &str) {
    let directory = tempfile::tempdir().unwrap();
    let mut values = valid(&directory);
    values.insert(variable, value.into());
    let problems = parse(&values).unwrap_err();
    let named: Vec<_> = problems.iter().map(|problem| problem.variable).collect();
    assert_eq!(named, [variable], "{variable}={value}");
    let shown = problems[0].to_string();
    assert!(shown.starts_with(variable), "{shown}");
    assert!(value.len() < 4 || !shown.contains(value), "{shown}");
}

#[test]
fn a_complete_configuration_listens_on_loopback() {
    let directory = tempfile::tempdir().unwrap();
    let config = parse(&valid(&directory)).unwrap();
    assert_eq!(config.listen.to_string(), "127.0.0.1:8080");
    assert_eq!(
        config.origins,
        ["tauri://localhost", "http://tauri.localhost"]
    );
    assert!(config.queue.is_none());
    assert_eq!(config.storage, StorageLimits::default());
}

#[test]
fn every_missing_variable_is_named_at_once() {
    let problems = Config::parse(|_| None).unwrap_err();
    let named: Vec<_> = problems.iter().map(|problem| problem.variable).collect();
    assert_eq!(named, [DATABASE, PORT, PUBLIC_URL, ORIGINS, CLIENT_ID]);
    for variable in named {
        rejects(variable, "  ");
    }
}

#[test]
fn the_public_url_must_be_a_secure_origin() {
    for value in [
        "http://cloud.test",
        "http://localhost.example.com",
        "http://10.0.0.1:8080",
        "https://cloud.test/",
        "https://cloud.test/v1",
        "https://user:word@cloud.test",
        "https://cloud.test?key=1",
        "https://*.example.com",
        "cloud.test",
        "ftp://localhost",
    ] {
        rejects(PUBLIC_URL, value);
    }
    let directory = tempfile::tempdir().unwrap();
    let mut values = valid(&directory);
    for local in [
        "http://localhost:8080",
        "http://127.0.0.1:8080",
        "http://[::1]:8080",
    ] {
        values.insert(PUBLIC_URL, local.into());
        assert_eq!(parse(&values).unwrap().public_url, local);
    }
}

#[test]
fn origins_are_exact() {
    for value in [
        "*",
        "null",
        "https://desktop.example,*",
        "https://desktop.example,",
        "https://desktop.example/",
        "https://*.example",
        "http://desktop.example",
    ] {
        rejects(ORIGINS, value);
    }
}

#[test]
fn unsafe_paths_ports_and_placeholders_are_refused() {
    for value in ["cloud.db", ":memory:", "/", "/no-such-directory/cloud.db"] {
        rejects(DATABASE, value);
    }
    for value in ["0", "65536", "http"] {
        rejects(PORT, value);
        rejects(QUEUE_PORT, value);
    }
    rejects(QUEUE_PORT, "8080");
    rejects(BIND, "localhost");
    rejects(CLIENT_ID, "replace-with-client-id");
    rejects(LOG_LEVEL, "debug");
    rejects(LOG_LEVEL, "trace");
}

#[test]
fn the_storage_ceiling_is_a_whole_number_of_gib() {
    for value in ["0", "-1", "1.5", "20GB", "99999999999"] {
        rejects(STORAGE, value);
    }
    let directory = tempfile::tempdir().unwrap();
    let mut values = valid(&directory);
    values.insert(STORAGE, "40".into());
    let storage = parse(&values).unwrap().storage;
    assert_eq!(storage.service_bytes, 40 << 30);
    assert_eq!(storage.owner_bytes, StorageLimits::default().owner_bytes);
}

#[test]
fn a_secure_public_url_needs_a_trusted_proxy_even_on_loopback() {
    let directory = tempfile::tempdir().unwrap();
    let mut values = valid(&directory);
    values.remove(PROXIES);
    let problems = parse(&values).unwrap_err();
    assert_eq!(problems.len(), 1);
    assert_eq!(problems[0].variable, PROXIES);
    values.insert(PUBLIC_URL, "http://localhost:8080".into());
    parse(&values).unwrap();
}

#[test]
fn an_open_listener_needs_a_narrow_trusted_proxy() {
    let directory = tempfile::tempdir().unwrap();
    let mut values = valid(&directory);
    values.remove(PROXIES);
    values.insert(PUBLIC_URL, "http://localhost:8080".into());
    values.insert(BIND, "0.0.0.0".into());
    let problems = parse(&values).unwrap_err();
    assert_eq!(problems[0].variable, PROXIES);
    values.insert(PROXIES, "10.0.1.0/24, fd00:1::/64".into());
    parse(&values).unwrap();
    for value in [
        "0.0.0.0/0",
        "::/0",
        "2001:db8::/28",
        "10.0.0.0/7",
        "10.0.1.0/33",
        "traefik",
        "10.0.0.1,",
    ] {
        rejects(PROXIES, value);
    }
}
