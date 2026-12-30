//! The git settings that decide where a push goes.

/// The settings a push of one branch reads. Empty values count as unset.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct PushConfig {
    /// `branch.<name>.remote`: a remote's name, a URL, or `.` for this repository.
    pub branch_remote: Option<String>,
    /// `branch.<name>.pushRemote`.
    pub branch_push_remote: Option<String>,
    /// `branch.<name>.merge`, the full ref of the upstream on `branch_remote`.
    pub merge: Option<String>,
    /// `remote.pushDefault`.
    pub push_default_remote: Option<String>,
    /// `push.default`.
    pub push_default: Option<String>,
}

impl PushConfig {
    /// Reads `git config --list -z` output, in which each entry is the key, a
    /// newline and the value. git prints section and variable names in lower
    /// case, and the last of several values wins.
    pub fn parse(output: &str, branch: &str) -> Self {
        let mut config = Self::default();
        for entry in output.split('\0') {
            let (key, value) = entry.split_once('\n').unwrap_or((entry, ""));
            let branch_setting = key
                .strip_prefix("branch.")
                .and_then(|rest| rest.strip_prefix(branch))
                .and_then(|rest| rest.strip_prefix('.'));
            let field = match (branch_setting, key) {
                (Some("remote"), _) => &mut config.branch_remote,
                (Some("pushremote"), _) => &mut config.branch_push_remote,
                (Some("merge"), _) => &mut config.merge,
                (_, "remote.pushdefault") => &mut config.push_default_remote,
                (_, "push.default") => &mut config.push_default,
                _ => continue,
            };
            *field = (!value.is_empty()).then(|| value.to_string());
        }
        config
    }

    /// The remote a push goes to when the caller names none: git's own order,
    /// then `origin`.
    pub fn remote(&self) -> &str {
        self.branch_push_remote
            .as_deref()
            .or(self.push_default_remote.as_deref())
            .or(self.branch_remote.as_deref().filter(|r| *r != "."))
            .unwrap_or("origin")
    }

    /// The upstream's branch name, when `push.default` sends pushes to the
    /// upstream and the upstream is on `remote`.
    pub fn upstream_target(&self, remote: &str) -> Option<&str> {
        let to_upstream = matches!(self.push_default.as_deref(), Some("upstream" | "tracking"));
        if !to_upstream || self.branch_remote.as_deref() != Some(remote) {
            return None;
        }
        self.merge.as_deref()?.strip_prefix("refs/heads/")
    }
}
