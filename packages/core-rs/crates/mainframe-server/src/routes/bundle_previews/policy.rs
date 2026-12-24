use mainframe_db::artifact_previews::Permissions;

/// The frame's `sandbox` tokens. `allow-same-origin` would hand the page the daemon's own
/// origin, and a popup could open a daemon address, so neither is ever here.
pub(super) fn sandbox(allow: Permissions) -> &'static str {
    if allow.actions {
        "allow-scripts allow-forms allow-modals allow-downloads"
    } else {
        "allow-scripts"
    }
}

/// Network means TLS only: the daemon listens on plain HTTP, so no source here names it,
/// not even after a redirect.
pub(super) fn content(allow: Permissions) -> String {
    let (remote, connect) = if allow.network {
        (" https:", "https: wss:")
    } else {
        ("", "'none'")
    };
    format!(
        "sandbox {sandbox}; default-src 'none'; script-src 'unsafe-inline' data:{remote}; \
         style-src 'unsafe-inline' data:{remote}; img-src data: blob:{remote}; \
         font-src data:{remote}; media-src data: blob:{remote}; connect-src {connect}; \
         frame-src 'none'; worker-src 'none'; form-action 'none'; base-uri about:",
        sandbox = sandbox(allow),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn allow(network: bool, saved_data: bool, actions: bool) -> Permissions {
        Permissions {
            network,
            saved_data,
            actions,
        }
    }

    fn directive(policy: &str, name: &str) -> String {
        let found: Vec<_> = policy
            .split("; ")
            .filter_map(|part| part.strip_prefix(name))
            .collect();
        assert_eq!(found.len(), 1, "{name} in {policy}");
        found[0].trim().to_owned()
    }

    #[test]
    fn only_the_network_permission_names_a_remote_source() {
        for (saved, actions) in [(false, false), (true, false), (false, true), (true, true)] {
            let off = content(allow(false, saved, actions));
            assert_eq!(directive(&off, "connect-src"), "'none'");
            assert!(!off.contains("http") && !off.contains("ws"), "{off}");
            let on = content(allow(true, saved, actions));
            assert_eq!(directive(&on, "connect-src"), "https: wss:");
        }
    }

    #[test]
    fn no_grant_reaches_the_daemon_or_leaves_the_opaque_origin() {
        for bits in 0..8 {
            let grant = allow(bits & 1 != 0, bits & 2 != 0, bits & 4 != 0);
            let policy = content(grant);
            assert_eq!(directive(&policy, "sandbox"), sandbox(grant));
            assert_eq!(sandbox(grant).contains("allow-forms"), grant.actions);
            for forbidden in [
                "allow-same-origin",
                "allow-popups",
                "allow-top-navigation",
                "'self'",
                "http:",
                " ws:",
                "*",
                "127.0.0.1",
                "localhost",
            ] {
                assert!(!policy.contains(forbidden), "{forbidden} in {policy}");
            }
            for closed in ["frame-src", "worker-src", "form-action"] {
                assert_eq!(directive(&policy, closed), "'none'");
            }
            assert_eq!(directive(&policy, "base-uri"), "about:");
        }
    }
}
