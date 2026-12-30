//! The SSH destination a person typed: `host` or `user@host`, where host may be
//! an alias from their own `~/.ssh/config`. Nothing here can become an ssh
//! option, a port, a jump host or a shell metacharacter.

use super::error::WorkerError;

const MAX_USER: usize = 32;
const MAX_HOST: usize = 253;
const MAX_LABEL: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SshTarget {
    user: Option<String>,
    host: String,
}

impl SshTarget {
    pub fn parse(raw: &str) -> Result<Self, WorkerError> {
        let raw = raw.trim();
        let (user, host) = match raw.split_once('@') {
            Some((user, host)) => (Some(user), host),
            None => (None, raw),
        };
        if user.is_some_and(|user| !valid_user(user)) || !valid_host(host) {
            return Err(WorkerError::InvalidTarget);
        }
        Ok(Self {
            user: user.map(str::to_string),
            host: host.to_string(),
        })
    }

    /// The single argument handed to ssh after `--`.
    pub fn destination(&self) -> String {
        match &self.user {
            Some(user) => format!("{user}@{}", self.host),
            None => self.host.clone(),
        }
    }

    pub fn host(&self) -> &str {
        &self.host
    }
}

fn valid_user(user: &str) -> bool {
    (1..=MAX_USER).contains(&user.len())
        && !user.starts_with(['-', '.'])
        && user
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.'))
}

fn valid_host(host: &str) -> bool {
    (1..=MAX_HOST).contains(&host.len())
        && !host.starts_with(['-', '.'])
        && !host.ends_with('.')
        && !host.contains("..")
        && host
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-' | b'.'))
}

/// A display label, defaulting to the host name.
pub fn label_for(target: &SshTarget, label: Option<&str>) -> Result<String, WorkerError> {
    let Some(label) = label.map(str::trim) else {
        return Ok(target.host().to_string());
    };
    let length = label.chars().count();
    if !(1..=MAX_LABEL).contains(&length) || label.chars().any(char::is_control) {
        return Err(WorkerError::InvalidLabel);
    }
    Ok(label.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_hosts_users_and_aliases() {
        for (raw, destination) in [
            ("build.example.com", "build.example.com"),
            ("  dev@10.0.0.4 ", "dev@10.0.0.4"),
            ("my_alias", "my_alias"),
            ("first.last@box-1", "first.last@box-1"),
        ] {
            let target = SshTarget::parse(raw).unwrap_or_else(|_| panic!("{raw}"));
            assert_eq!(target.destination(), destination);
        }
    }

    #[test]
    fn rejects_anything_that_could_reach_ssh_as_an_option_or_command() {
        for raw in [
            "",
            "-oProxyCommand=sh",
            "user@-oProxyCommand=sh",
            "-l@host",
            "host;reboot",
            "host name",
            "host:2222",
            "a@b@c",
            "[::1]",
            "host$(id)",
            "user@",
            "@host",
            ".hidden",
            "host..example",
            "host\nother",
            "ssh://host",
        ] {
            assert_eq!(
                SshTarget::parse(raw),
                Err(WorkerError::InvalidTarget),
                "{raw:?}"
            );
        }
    }

    #[test]
    fn labels_default_to_the_host_and_reject_control_characters() {
        let target = SshTarget::parse("dev@box").unwrap();
        assert_eq!(label_for(&target, None).unwrap(), "box");
        assert_eq!(label_for(&target, Some(" Lab box ")).unwrap(), "Lab box");
        for bad in ["", "   ", "tab\there", &"x".repeat(65)] {
            assert_eq!(
                label_for(&target, Some(bad)),
                Err(WorkerError::InvalidLabel)
            );
        }
    }
}
