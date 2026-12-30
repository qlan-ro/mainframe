//! Argument lists for the system OpenSSH client. Every call that connects keeps
//! the person's own config and keys but forces batch mode, strict host-key
//! checking and no agent, X11 or config-supplied forwarding. Remote commands
//! are fixed strings.

use std::path::Path;

use super::error::WorkerError;
use super::site::Site;
use super::target::SshTarget;

pub const SSH_PROGRAM: &str = "/usr/bin/ssh";

const HARDENING: [&str; 14] = [
    "BatchMode=yes",
    "StrictHostKeyChecking=yes",
    "UpdateHostKeys=no",
    "VerifyHostKeyDNS=no",
    "PasswordAuthentication=no",
    "KbdInteractiveAuthentication=no",
    "ForwardAgent=no",
    "ForwardX11=no",
    "ExitOnForwardFailure=yes",
    "GatewayPorts=no",
    "PermitLocalCommand=no",
    "Tunnel=no",
    "RequestTTY=no",
    "ConnectTimeout=15",
];

fn base(extra: &[&str]) -> Vec<String> {
    let mut args = vec!["-T".to_string()];
    for option in HARDENING.iter().chain(extra) {
        args.push("-o".into());
        args.push((*option).to_string());
    }
    args
}

fn finish(mut args: Vec<String>, target: &SshTarget, remote: &[&str]) -> Vec<String> {
    args.push("--".into());
    args.push(target.destination());
    args.extend(remote.iter().map(|part| (*part).to_string()));
    args
}

/// Drops forwards from the person's config, and any `-L` of the same call.
const NO_CONFIG_FORWARDS: &str = "ClearAllForwardings=yes";

/// Runs the worker script read from stdin with fixed, validated arguments.
pub fn script_args(target: &SshTarget, op_args: &[&str]) -> Vec<String> {
    let mut remote = vec!["/bin/sh", "-s", "--"];
    remote.extend_from_slice(op_args);
    finish(
        base(&["ControlMaster=no", "ControlPath=none", NO_CONFIG_FORWARDS]),
        target,
        &remote,
    )
}

/// A person's own sign-in in a terminal: a TTY for the fixed `command` and
/// nothing forwarded. Every other hardening option still applies.
pub fn interactive_args(target: &SshTarget, command: &str) -> Vec<String> {
    let mut args = vec!["-tt".to_string()];
    let extra = [
        "RequestTTY=force",
        "ControlMaster=no",
        "ControlPath=none",
        NO_CONFIG_FORWARDS,
    ];
    let options = HARDENING.iter().filter(|o| !o.starts_with("RequestTTY="));
    for option in options.chain(extra.iter()) {
        args.push("-o".into());
        args.push((*option).to_string());
    }
    finish(args, target, &[command])
}

/// Streams stdin into the worker's upload folder under a random name.
pub fn upload_args(site: &Site, nonce: &str) -> Vec<String> {
    let path = format!("{}/incoming/{nonce}.tar.gz", site.root());
    finish(
        base(&["ControlMaster=no", "ControlPath=none", NO_CONFIG_FORWARDS]),
        &site.target,
        &["cat", ">", &path],
    )
}

/// The supervised connection that owns this Mac's forward. Keeps no shell.
pub fn master_args(target: &SshTarget, control: &Path) -> Vec<String> {
    let mut args = base(&[
        "ControlMaster=yes",
        NO_CONFIG_FORWARDS,
        "ControlPersist=no",
        "ServerAliveInterval=15",
        "ServerAliveCountMax=3",
    ]);
    args.extend(["-N".into(), "-S".into(), control.display().to_string()]);
    finish(args, target, &[])
}

/// Sends `op` to the master on `control`. Reads no config: `-O forward` would
/// also ask for every forward the person configured for this host.
fn control_args(control: &Path, op: &str) -> Vec<String> {
    let mut args = vec!["-F".into(), "/dev/null".into()];
    args.extend(base(&[]));
    args.extend(["-S".into(), control.display().to_string()]);
    args.extend(["-O".into(), op.into()]);
    args
}

/// Asks the master whether it is up.
pub fn check_args(target: &SshTarget, control: &Path) -> Vec<String> {
    finish(control_args(control, "check"), target, &[])
}

/// Asks the master to listen on this Mac's loopback only and forward to the
/// worker's loopback port on the server.
pub fn forward_args(target: &SshTarget, control: &Path, local: u16, remote: u16) -> Vec<String> {
    let mut args = control_args(control, "forward");
    args.extend(["-L".into(), format!("127.0.0.1:{local}:127.0.0.1:{remote}")]);
    finish(args, target, &[])
}

/// Maps ssh's own diagnostics to a fixed error without returning them.
pub fn classify_failure(stderr: &str) -> WorkerError {
    let text = stderr.to_ascii_lowercase();
    if text.contains("host key verification failed")
        || text.contains("no matching host key")
        || text.contains("remote host identification has changed")
    {
        WorkerError::HostKeyNotTrusted
    } else if text.contains("permission denied")
        || text.contains("too many authentication failures")
    {
        WorkerError::KeyLoginFailed
    } else if text.contains("could not resolve hostname")
        || text.contains("connection refused")
        || text.contains("connection timed out")
        || text.contains("no route to host")
        || text.contains("network is unreachable")
    {
        WorkerError::HostUnreachable
    } else {
        WorkerError::SshFailed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn option_values(args: &[String]) -> Vec<&str> {
        args.windows(2)
            .filter(|pair| pair[0] == "-o")
            .map(|pair| pair[1].as_str())
            .collect()
    }

    #[test]
    fn every_invocation_is_batch_strict_and_forwards_nothing_by_default() {
        let target = SshTarget::parse("dev@box").unwrap();
        let control = Path::new("/tmp/mfw/c");
        for args in [
            script_args(&target, &["prepare", "1.2.3"]),
            upload_args(
                &Site {
                    target: target.clone(),
                    project_worker: None,
                },
                "abcd",
            ),
            master_args(&target, control),
            check_args(&target, control),
            forward_args(&target, control, 50000, 40000),
            interactive_args(&target, "true"),
        ] {
            let options = option_values(&args);
            for required in [
                "BatchMode=yes",
                "StrictHostKeyChecking=yes",
                "ForwardAgent=no",
                "PasswordAuthentication=no",
            ] {
                assert!(
                    options.contains(&required),
                    "{required} missing from {args:?}"
                );
            }
            let dash = args.iter().position(|arg| arg == "--").unwrap();
            assert_eq!(args[dash + 1], "dev@box");
        }
    }

    #[test]
    fn forwards_bind_this_macs_loopback_to_the_servers_loopback() {
        let target = SshTarget::parse("box").unwrap();
        let args = forward_args(&target, Path::new("/tmp/c"), 50001, 40002);
        let spec = args
            .iter()
            .position(|arg| arg == "-L")
            .map(|i| &args[i + 1]);
        assert_eq!(
            spec.map(String::as_str),
            Some("127.0.0.1:50001:127.0.0.1:40002")
        );
        assert!(!option_values(&args).contains(&NO_CONFIG_FORWARDS));
        let master = master_args(&target, Path::new("/tmp/c"));
        assert!(option_values(&master).contains(&NO_CONFIG_FORWARDS));
    }

    #[test]
    fn control_commands_read_no_config_so_they_ask_for_no_configured_forward() {
        let target = SshTarget::parse("box").unwrap();
        let control = Path::new("/tmp/c");
        for (args, reads_config) in [
            (check_args(&target, control), false),
            (forward_args(&target, control, 50001, 40002), false),
            (master_args(&target, control), true),
            (script_args(&target, &["prepare", "1.2.3"]), true),
        ] {
            let skips = args.windows(2).any(|pair| pair == ["-F", "/dev/null"]);
            assert_eq!(skips, !reads_config, "{args:?}");
        }
    }

    #[test]
    fn sign_in_gets_a_tty_but_no_forwards() {
        let target = SshTarget::parse("dev@box").unwrap();
        let args = interactive_args(&target, "exec true");
        let options = option_values(&args);
        assert_eq!(args[0], "-tt");
        assert!(options.contains(&"RequestTTY=force"));
        assert!(!options.contains(&"RequestTTY=no"));
        assert!(options.contains(&NO_CONFIG_FORWARDS));
        assert!(!args
            .iter()
            .any(|arg| arg == "-T" || arg == "-L" || arg == "-R"));
        assert_eq!(&args[args.len() - 2..], ["dev@box", "exec true"]);
    }

    #[test]
    fn ssh_diagnostics_map_to_fixed_errors() {
        for (stderr, expected) in [
            ("Host key verification failed.\r\n", WorkerError::HostKeyNotTrusted),
            ("No ED25519 host key is known for box and you have requested strict checking.\nHost key verification failed.", WorkerError::HostKeyNotTrusted),
            ("dev@box: Permission denied (publickey).", WorkerError::KeyLoginFailed),
            ("ssh: Could not resolve hostname box: nodename nor servname", WorkerError::HostUnreachable),
            ("something else", WorkerError::SshFailed),
        ] {
            assert_eq!(classify_failure(stderr), expected, "{stderr}");
        }
    }
}
