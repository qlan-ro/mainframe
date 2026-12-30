//! Which arguments run the daemon, which select a subcommand, and which fail.

use super::*;

fn args(values: &[&str]) -> Vec<String> {
    values.iter().map(ToString::to_string).collect()
}

fn command(values: &[&str]) -> Command {
    match Invocation::parse(&args(values)) {
        Ok(Invocation::Command(command)) => command,
        other => panic!("{values:?} parsed to {other:?}"),
    }
}

#[test]
fn version_has_three_spellings() {
    for spelling in ["--version", "-v", "version"] {
        assert_eq!(command(&[spelling]), Command::Version);
    }
}

#[test]
fn help_has_two_spellings() {
    for spelling in ["--help", "-h"] {
        assert_eq!(command(&[spelling]), Command::Help);
    }
}

#[test]
fn update_keeps_the_arguments_after_the_subcommand() {
    assert_eq!(
        command(&["update", "--pre", "--dir", "/opt/mf"]),
        Command::Update(args(&["--pre", "--dir", "/opt/mf"]))
    );
}

#[test]
fn pair_and_status_are_subcommands() {
    assert_eq!(command(&["pair"]), Command::Pair { code_only: false });
    assert_eq!(
        command(&["pair", "--code"]),
        Command::Pair { code_only: true }
    );
    assert_eq!(command(&["status"]), Command::Status);
}

#[test]
fn no_arguments_or_the_desktop_flags_start_the_daemon() {
    for values in [
        &[][..],
        &["--shell-env-resolved"],
        &["--sidecar-parent-pid=123"],
        &["--quiet-stdout"],
        &[
            "--sidecar-parent-pid=123",
            "--quiet-stdout",
            "--shell-env-resolved",
        ],
    ] {
        assert_eq!(Invocation::parse(&args(values)), Ok(Invocation::Daemon));
    }
}

#[test]
fn unknown_arguments_are_rejected_before_the_daemon_starts() {
    for (values, culprit) in [
        (&["--bogus"][..], "--bogus"),
        (&["help"], "help"),
        (&["--shell-env-resolved", "--help"], "--help"),
        (&["--sidecar-parent-pid=0"], "--sidecar-parent-pid=0"),
        (&["--sidecar-parent-pid=abc"], "--sidecar-parent-pid=abc"),
        (&["--sidecar-parent-pid", "123"], "--sidecar-parent-pid"),
        (&["pair", "--qr"], "--qr"),
        (&["pair", "--code", "x"], "--code"),
    ] {
        assert_eq!(
            Invocation::parse(&args(values)),
            Err(UsageError(culprit.to_string()))
        );
    }
}

#[test]
fn usage_names_the_daemon_flags_and_isolation_variables() {
    for expected in [
        "--shell-env-resolved",
        "--sidecar-parent-pid=<pid>",
        "MAINFRAME_DATA_DIR",
        "DAEMON_PORT",
    ] {
        assert!(USAGE.contains(expected), "usage lacks {expected}");
    }
}
