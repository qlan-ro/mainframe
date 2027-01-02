use super::*;
use tempfile::{TempDir, tempdir};

const HOME: &str = "/home/dev";

fn env(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
    let pairs: Vec<(String, String)> = [("HOME", HOME)]
        .iter()
        .chain(pairs)
        .map(|(key, value)| (key.to_string(), value.to_string()))
        .collect();
    move |key| {
        let found = pairs.iter().rev().find(|(name, _)| name == key);
        found.map(|(_, value)| value.clone())
    }
}

fn folder(config: &str) -> TempDir {
    let dir = tempdir().unwrap();
    fs::write(dir.path().join(CONFIG_FILE), config).unwrap();
    dir
}

#[test]
fn the_config_dir_is_the_chosen_one_or_the_one_in_the_home_folder() {
    let default = PathBuf::from("/home/dev/.mainframe");
    assert_eq!(config_dir(env(&[])), default);
    assert_eq!(config_dir(env(&[("MAINFRAME_DATA_DIR", "")])), default);
    let chosen = env(&[("MAINFRAME_DATA_DIR", "/srv/chosen")]);
    assert_eq!(config_dir(chosen), PathBuf::from("/srv/chosen"));
}

#[test]
fn the_environment_wins_over_the_file_and_the_file_over_the_defaults() {
    let dir = folder(
        r#"{"port":40000,"dataDir":"/srv/file","authSecret":"s","tunnelUrl":"https://x","extra":1}"#,
    );
    let config = load(dir.path(), env(&[]));
    assert_eq!(
        (config.port, config.data_dir.as_str()),
        (40000, "/srv/file")
    );
    assert_eq!(config.auth_secret.as_deref(), Some("s"));
    assert_eq!(config.tunnel_url.as_deref(), Some("https://x"));

    let chosen = env(&[
        ("DAEMON_PORT", "41000"),
        ("MAINFRAME_DATA_DIR", "/srv/env"),
        ("TUNNEL", "true"),
    ]);
    let config = load(dir.path(), chosen);
    assert_eq!((config.port, config.data_dir.as_str()), (41000, "/srv/env"));
    assert_eq!(config.auth_secret.as_deref(), Some("s"));
    assert_eq!(config.tunnel, Some(true));
}

#[test]
fn a_blank_data_dir_counts_as_unset() {
    for blank in ["", "   ", "\\t\\n"] {
        let dir = folder(&format!(r#"{{"dataDir":"{blank}"}}"#));
        assert_eq!(load(dir.path(), env(&[])).data_dir, "/home/dev/.mainframe");
    }
    let dir = folder(r#"{"dataDir":"/srv/file"}"#);
    let blank = env(&[("MAINFRAME_DATA_DIR", " ")]);
    assert_eq!(load(dir.path(), blank).data_dir, "/srv/file");
}

#[test]
fn a_missing_file_or_one_with_any_bad_field_contributes_nothing() {
    let missing = tempdir().unwrap();
    let broken = folder("{not json");
    let wrong_type = folder(r#"{"port":70000,"dataDir":"/srv/ignored","authSecret":"s"}"#);
    for dir in [missing, broken, wrong_type] {
        let config = load(dir.path(), env(&[]));
        assert_eq!(config.port, DEFAULT_PORT);
        assert_eq!(config.data_dir, "/home/dev/.mainframe");
        assert_eq!(config.auth_secret, None);
    }
}

#[test]
fn an_empty_secret_counts_as_unset() {
    let secret = |in_env: &[(&str, &str)], file: &str| {
        let dir = folder(&format!(r#"{{"authSecret":"{file}"}}"#));
        auth_secret(&load(dir.path(), env(&[])), env(in_env))
    };
    let (set, empty) = (("AUTH_TOKEN_SECRET", "env"), ("AUTH_TOKEN_SECRET", ""));
    assert_eq!(secret(&[set], "file").as_deref(), Some("env"));
    assert_eq!(secret(&[empty], "file").as_deref(), Some("file"));
    assert_eq!(secret(&[], "file").as_deref(), Some("file"));
    assert_eq!(secret(&[empty], ""), None);
}

#[test]
fn a_parse_error_is_described_without_the_value() {
    let error = serde_json::from_str::<PartialMainframeConfig>(r#"{"authSecret":424242}"#);
    let error = error.unwrap_err();
    assert!(error.to_string().contains("424242"));
    assert_eq!(
        describe_parse_error(&error),
        "Data error at line 1 column 20"
    );
}
