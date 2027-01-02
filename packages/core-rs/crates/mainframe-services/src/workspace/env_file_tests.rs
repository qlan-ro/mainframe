use std::os::unix::fs::{PermissionsExt as _, symlink};
use std::process::Command;

use tempfile::TempDir;

use super::*;

const KEY: &str = "made-up-value-7431";

fn repository() -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    git(&dir, &["init", "-q"]);
    dir
}

fn git(dir: &TempDir, args: &[&str]) -> bool {
    let run = Command::new("git").args(args).current_dir(dir).output();
    run.unwrap().status.success()
}

async fn fill(dir: &TempDir, value: &str) -> Result<(), EnvFileError> {
    let ready = prepare(dir.path().to_str().unwrap(), "POSTBOX_KEY", value).await?;
    ready.write().await
}

fn content(dir: &TempDir) -> String {
    std::fs::read_to_string(dir.path().join(ENV_FILE)).unwrap()
}

#[tokio::test]
async fn a_key_goes_into_a_file_git_ignores_and_only_the_owner_reads() {
    let dir = repository();
    fill(&dir, KEY).await.unwrap();
    assert_eq!(content(&dir), format!("POSTBOX_KEY={KEY}\n"));
    let mode = dir.path().join(ENV_FILE).metadata().unwrap().permissions();
    assert_eq!(mode.mode() & 0o777, 0o600);
    assert!(git(&dir, &["check-ignore", "-q", ENV_FILE]));
    let names: Vec<_> = std::fs::read_dir(&dir).unwrap().collect();
    assert_eq!(names.len(), 2, "only .git and the file: {names:?}");
}

#[tokio::test]
async fn the_other_lines_stay_and_the_name_is_set_once() {
    for (before, after) in [
        ("# local\nPORT=3000", "# local\nPORT=3000\nNEW\n"),
        ("A=1\r\nPOSTBOX_KEY=old\nB=2\n", "A=1\r\nNEW\nB=2\n"),
        ("export POSTBOX_KEY = 'old'\nPOSTBOX_KEY=older\n", "NEW\n"),
        (
            "POSTBOX_KEY_2=x\n#POSTBOX_KEY=\n",
            "POSTBOX_KEY_2=x\n#POSTBOX_KEY=\nNEW\n",
        ),
        (
            "POSTBOX_KEY=\"one\ntwo\"\n",
            "POSTBOX_KEY=\"one\ntwo\"\nNEW\n",
        ),
    ] {
        let dir = repository();
        std::fs::write(dir.path().join(ENV_FILE), before).unwrap();
        fill(&dir, KEY).await.unwrap();
        let expected = after.replace("NEW", &format!("POSTBOX_KEY={KEY}"));
        assert_eq!(content(&dir), expected, "{before:?}");
    }
}

#[tokio::test]
async fn a_value_is_quoted_when_a_reader_would_change_it() {
    for (value, written) in [
        ("a#b $c", Some("'a#b $c'")),
        ("it's", Some("\"it's\"")),
        (" padded ", Some("padded")),
        ("it's $5", None),
        ("two\nlines", None),
        ("  ", None),
    ] {
        let dir = repository();
        let filled = fill(&dir, value).await;
        match written {
            Some(written) => assert_eq!(content(&dir), format!("POSTBOX_KEY={written}\n")),
            None => assert_eq!(filled, Err(EnvFileError::InvalidValue), "{value:?}"),
        }
    }
}

#[tokio::test]
async fn a_link_is_neither_followed_nor_read() {
    let (dir, outside) = (repository(), tempfile::tempdir().unwrap());
    let target = outside.path().join("other.env");
    std::fs::write(&target, "KEEP=1\n").unwrap();
    symlink(&target, dir.path().join(ENV_FILE)).unwrap();
    assert_eq!(fill(&dir, KEY).await, Err(EnvFileError::NotAFile));
    assert_eq!(std::fs::read_to_string(target).unwrap(), "KEEP=1\n");
}

#[tokio::test]
async fn nothing_is_written_where_git_would_take_the_file() {
    let tracked = repository();
    std::fs::write(tracked.path().join(ENV_FILE), "A=1\n").unwrap();
    assert!(git(&tracked, &["add", ENV_FILE]));
    assert_eq!(fill(&tracked, KEY).await, Err(EnvFileError::Tracked));
    assert_eq!(content(&tracked), "A=1\n");

    let wanted = repository();
    std::fs::write(wanted.path().join(".gitignore"), "!.env.local\n").unwrap();
    assert_eq!(fill(&wanted, KEY).await, Err(EnvFileError::NotIgnored));
    assert!(!wanted.path().join(ENV_FILE).exists());
}

#[test]
fn only_names_a_shell_takes() {
    for (name, takes) in [
        ("POSTBOX_KEY", true),
        ("_a1", true),
        ("1A", false),
        ("A-B", false),
        ("A=B", false),
        ("", false),
    ] {
        assert_eq!(is_env_name(name), takes, "{name}");
    }
}
