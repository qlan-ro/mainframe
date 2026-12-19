use super::{daemon_data_dir_override, daemon_port, parse_daemon_port};
use std::path::PathBuf;

#[test]
fn parse_uses_value_then_falls_back() {
    assert_eq!(parse_daemon_port(Some("31416".into())), 31416);
    assert_eq!(parse_daemon_port(Some("not-a-port".into())), 31415);
    assert_eq!(parse_daemon_port(None), 31415);
}

#[test]
fn daemon_port_reads_the_daemon_port_env() {
    std::env::set_var("DAEMON_PORT", "31416");
    assert_eq!(daemon_port(), 31416);
    std::env::remove_var("DAEMON_PORT");
    assert_eq!(daemon_port(), 31415);
}

#[test]
fn daemon_data_dir_override_reads_mainframe_data_dir_env() {
    let dir = std::ffi::OsString::from("/tmp/mainframe-tauri-test-data");

    assert_eq!(
        daemon_data_dir_override(Some(dir.clone())),
        Some(PathBuf::from(dir))
    );
    assert_eq!(daemon_data_dir_override(None), None);
}
