//! Which first argument selects which subcommand.

use super::*;

fn args(values: &[&str]) -> Vec<String> {
    values.iter().map(ToString::to_string).collect()
}

#[test]
fn version_has_three_spellings() {
    for spelling in ["--version", "-v", "version"] {
        assert_eq!(Command::parse(&args(&[spelling])), Some(Command::Version));
    }
}

#[test]
fn update_keeps_the_arguments_after_the_subcommand() {
    assert_eq!(
        Command::parse(&args(&["update", "--pre", "--dir", "/opt/mf"])),
        Some(Command::Update(args(&["--pre", "--dir", "/opt/mf"])))
    );
}

#[test]
fn pair_and_status_are_subcommands() {
    assert_eq!(Command::parse(&args(&["pair"])), Some(Command::Pair));
    assert_eq!(Command::parse(&args(&["status"])), Some(Command::Status));
}

#[test]
fn no_arguments_or_daemon_flags_start_the_daemon() {
    assert_eq!(Command::parse(&[]), None);
    assert_eq!(
        Command::parse(&args(&["--sidecar-parent-pid=42", "--shell-env-resolved"])),
        None
    );
}
