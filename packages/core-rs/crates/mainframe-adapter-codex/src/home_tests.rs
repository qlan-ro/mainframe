use super::*;
use std::fs;

#[test]
fn isolated_spawn_sets_home_and_owner_spawn_inherits_it() {
    let home = Path::new("/test/mainframe/codex-home");
    let isolated = crate::session::build_app_server_command("codex", None, "/usr/bin", Some(home));
    assert!(
        isolated
            .as_std()
            .get_envs()
            .any(|(key, value)| { key == "CODEX_HOME" && value == Some(home.as_os_str()) })
    );

    let owner = crate::session::build_app_server_command("codex", None, "/usr/bin", None);
    assert!(
        !owner
            .as_std()
            .get_envs()
            .any(|(key, _)| key == "CODEX_HOME")
    );
}

#[test]
fn provisioning_reuses_links_and_leaves_owner_home_alone() {
    let owner = tempfile::tempdir().unwrap();
    let data = tempfile::tempdir().unwrap();
    let owner = owner.path().canonicalize().unwrap();
    fs::write(
        owner.join("config.toml"),
        "cli_auth_credentials_store = 'file'",
    )
    .unwrap();
    fs::write(owner.join("auth.fixture.lock"), "").unwrap();
    fs::create_dir(owner.join("skills")).unwrap();
    fs::create_dir(owner.join("sessions")).unwrap();
    fs::create_dir(owner.join("memories")).unwrap();

    let home = provision(&owner, data.path()).unwrap().unwrap();
    assert_eq!(provision(&owner, data.path()).unwrap(), Some(home.clone()));
    for name in ["config.toml", "skills", "auth.fixture.lock"] {
        assert_eq!(fs::read_link(home.join(name)).unwrap(), owner.join(name));
    }
    assert_eq!(fs::read_dir(&home).unwrap().count(), 3);
    assert_eq!(fs::read_dir(&owner).unwrap().count(), 5);
    assert_eq!(
        fs::read_to_string(owner.join("config.toml")).unwrap(),
        "cli_auth_credentials_store = 'file'"
    );
}

#[test]
fn non_file_credential_stores_use_owner_home() {
    let owner = tempfile::tempdir().unwrap();
    let data = tempfile::tempdir().unwrap();
    for mode in ["auto", "keyring", "ephemeral"] {
        fs::write(
            owner.path().join("config.toml"),
            format!("cli_auth_credentials_store = '{mode}'"),
        )
        .unwrap();
        assert_eq!(provision(owner.path(), data.path()).unwrap(), None);
    }
    assert_eq!(fs::read_dir(data.path()).unwrap().count(), 0);
}

#[tokio::test]
async fn transcript_lookup_uses_the_chat_store() {
    let isolated = tempfile::tempdir().unwrap();
    let other = tempfile::tempdir().unwrap();
    let root = isolated.path().join("sessions");
    fs::create_dir(&root).unwrap();
    let thread_id = "00000000-0000-0000-0000-000000000001";
    let rollout = root.join(format!("rollout-2026-12-11T00-00-00-{thread_id}.jsonl"));
    fs::write(&rollout, "").unwrap();
    let db = rusqlite::Connection::open(isolated.path().join("state_5.sqlite")).unwrap();
    db.execute_batch(
        "CREATE TABLE threads (id TEXT, agent_nickname TEXT, agent_role TEXT, rollout_path TEXT);",
    )
    .unwrap();
    db.execute(
        "INSERT INTO threads VALUES (?, 'Example', 'explorer', ?)",
        [thread_id, rollout.to_str().unwrap()],
    )
    .unwrap();
    use mainframe_types::transcript::TranscriptLocation;
    assert_eq!(
        crate::transcript::locate_in_home(thread_id, Some(isolated.path())).await,
        Some(TranscriptLocation::Present(
            rollout.canonicalize().unwrap().to_str().unwrap().into()
        ))
    );
    assert_ne!(
        crate::transcript::locate_in_home(thread_id, Some(other.path())).await,
        Some(TranscriptLocation::Present(
            rollout.canonicalize().unwrap().to_str().unwrap().into()
        ))
    );
}
