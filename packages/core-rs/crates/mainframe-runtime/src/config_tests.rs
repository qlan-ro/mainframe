use super::persist::{save_config_in, update_file};
use super::*;
use serde_json::Value;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use tempfile::tempdir;

/// What `dir` configures, without this process's environment.
fn stored_config(dir: &Path) -> MainframeConfig {
    mainframe_config::load(dir, |_| None)
}

#[test]
fn boot_paths_put_database_and_logs_under_configured_data_dir() {
    let config = MainframeConfig {
        data_dir: "/srv/mainframe-data".into(),
        ..stored_config(Path::new("/nonexistent"))
    };
    let paths = boot_paths(&config, Path::new("/home/dev/.mainframe"));
    assert_eq!(
        paths,
        BootPaths {
            config_dir: PathBuf::from("/home/dev/.mainframe"),
            data_dir: PathBuf::from("/srv/mainframe-data"),
            db_path: PathBuf::from("/srv/mainframe-data/mainframe.db"),
            legacy_db_path: PathBuf::from("/home/dev/.mainframe/mainframe.db"),
            log_dir: PathBuf::from("/srv/mainframe-data/logs"),
        }
    );
}

#[test]
fn boot_paths_match_legacy_when_data_dir_is_the_config_dir() {
    let config = MainframeConfig {
        data_dir: "/home/dev/.mainframe".into(),
        ..stored_config(Path::new("/nonexistent"))
    };
    let paths = boot_paths(&config, Path::new("/home/dev/.mainframe"));
    assert_eq!(
        paths.db_path,
        PathBuf::from("/home/dev/.mainframe/mainframe.db")
    );
    assert_eq!(
        paths.legacy_db_path,
        PathBuf::from("/home/dev/.mainframe/mainframe.db")
    );
    assert_eq!(paths.log_dir, PathBuf::from("/home/dev/.mainframe/logs"));
}

fn tunnel_token(token: &str) -> PartialMainframeConfig {
    PartialMainframeConfig {
        tunnel_token: Some(token.into()),
        ..Default::default()
    }
}

pub(super) fn stored(dir: &Path) -> Value {
    serde_json::from_str(&fs::read_to_string(dir.join(CONFIG_FILE)).unwrap()).unwrap()
}

#[test]
fn save_round_trips_and_pretty_prints() {
    let dir = tempdir().unwrap();
    save_config_in(
        dir.path(),
        PartialMainframeConfig {
            auth_secret: Some("deadbeef".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(
        stored_config(dir.path()).auth_secret.as_deref(),
        Some("deadbeef")
    );
    let written = fs::read_to_string(dir.path().join(CONFIG_FILE)).unwrap();
    assert_eq!(written, "{\n  \"authSecret\": \"deadbeef\"\n}");
}

#[test]
fn save_touches_only_the_changed_keys() {
    let dir = tempdir().unwrap();
    fs::write(
        dir.path().join(CONFIG_FILE),
        r#"{"port":40000,"authSecret":"kept","futureKey":{"nested":true}}"#,
    )
    .unwrap();
    save_config_in(dir.path(), tunnel_token("new")).unwrap();
    assert_eq!(
        stored(dir.path()),
        serde_json::json!({
            "port": 40000,
            "authSecret": "kept",
            "futureKey": { "nested": true },
            "tunnelToken": "new",
        })
    );
}

#[test]
fn saved_file_is_owner_only_even_when_it_was_not() {
    let dir = tempdir().unwrap();
    let path = dir.path().join(CONFIG_FILE);
    fs::write(&path, "{}").unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
    save_config_in(dir.path(), tunnel_token("t")).unwrap();
    assert_eq!(
        fs::metadata(&path).unwrap().permissions().mode() & 0o777,
        0o600
    );
}

#[test]
fn restricting_a_chosen_dir_touches_only_its_config_file() {
    let dir = tempdir().unwrap();
    let mode = |path: &Path| fs::metadata(path).unwrap().permissions().mode() & 0o777;
    fs::set_permissions(dir.path(), fs::Permissions::from_mode(0o770)).unwrap();
    restrict_config_dir(dir.path());
    let path = dir.path().join(CONFIG_FILE);
    fs::write(&path, r#"{"authSecret":"s"}"#).unwrap();
    fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
    restrict_config_dir(dir.path());
    assert_eq!(mode(dir.path()), 0o770);
    assert_eq!(mode(&path), 0o600);
    assert_eq!(fs::read_to_string(&path).unwrap(), r#"{"authSecret":"s"}"#);
}

fn moved_aside(dir: &Path) -> Vec<Vec<u8>> {
    fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.to_string_lossy().contains("config.json.invalid."))
        .map(|path| fs::read(path).unwrap())
        .collect()
}

#[test]
fn save_moves_an_unparseable_file_aside_instead_of_destroying_it() {
    for content in [
        b"{not json".as_slice(),
        br#"{"port":70000,"authSecret":"only-copy"}"#,
        b"[]",
        b"{\"authSecret\":\"\xff\"}",
    ] {
        let dir = tempdir().unwrap();
        fs::write(dir.path().join(CONFIG_FILE), content).unwrap();
        assert!(stored_config(dir.path()).auth_secret.is_none());
        save_config_in(dir.path(), tunnel_token("new")).unwrap();
        assert_eq!(moved_aside(dir.path()), [content]);
        assert_eq!(
            stored(dir.path()),
            serde_json::json!({ "tunnelToken": "new" })
        );
    }
}

#[test]
fn concurrent_saves_keep_every_change() {
    let dir = tempdir().unwrap();
    std::thread::scope(|scope| {
        for index in 0..16 {
            let dir = dir.path();
            scope.spawn(move || {
                update_file(dir, |file| {
                    file.insert(format!("key{index}"), index.into());
                })
                .unwrap();
            });
        }
    });
    assert_eq!(stored(dir.path()).as_object().unwrap().len(), 16);
}

#[test]
fn generate_auth_secret_is_64_hex_chars() {
    let secret = generate_auth_secret();
    assert_eq!(secret.len(), 64);
    assert!(secret.chars().all(|c| c.is_ascii_hexdigit()));
    // Randomness: two calls differ with overwhelming probability.
    assert_ne!(secret, generate_auth_secret());
}
