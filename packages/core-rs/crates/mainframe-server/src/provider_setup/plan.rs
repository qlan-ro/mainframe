//! What Install and Sign in run for each provider: fixed programs and
//! arguments, never a shell string. The official sources are the ones a
//! personal worker's `providers.sh` uses.

use std::path::Path;

use mainframe_types::provider_setup::SetupProvider;
use reqwest::Url;

use crate::cli_update::install::CommandSpec;

pub(super) const PROVIDERS: [SetupProvider; 2] = [SetupProvider::Claude, SetupProvider::Codex];

pub(super) struct Plan {
    pub(super) id: &'static str,
    pub(super) name: &'static str,
    installer_url: &'static str,
    installer_shell: &'static str,
    account_args: &'static [&'static str],
    sign_in_args: &'static [&'static str],
    /// Where the CLI's sign-in page may be, subdomains included.
    sign_in_hosts: &'static [&'static str],
    pub(super) docs_url: &'static str,
}

const CLAUDE: Plan = Plan {
    id: "claude",
    name: "Claude Code",
    installer_url: "https://claude.ai/install.sh",
    installer_shell: "bash",
    account_args: &["auth", "status"],
    sign_in_args: &["auth", "login"],
    sign_in_hosts: &["claude.ai", "claude.com", "anthropic.com"],
    docs_url: "https://code.claude.com/docs/en/setup",
};

const CODEX: Plan = Plan {
    id: "codex",
    name: "Codex",
    installer_url: "https://chatgpt.com/codex/install.sh",
    installer_shell: "sh",
    account_args: &["login", "status"],
    sign_in_args: &["login"],
    sign_in_hosts: &["openai.com", "chatgpt.com"],
    docs_url: "https://developers.openai.com/codex/cli",
};

pub(super) fn plan(provider: SetupProvider) -> &'static Plan {
    match provider {
        SetupProvider::Claude => &CLAUDE,
        SetupProvider::Codex => &CODEX,
    }
}

fn command(program: impl Into<String>, args: &[&str]) -> CommandSpec {
    CommandSpec {
        program: program.into(),
        args: args.iter().map(|arg| (*arg).to_owned()).collect(),
    }
}

impl Plan {
    /// Saves the official installer as `file`. A redirect off HTTPS fails, and
    /// so does a partial download.
    pub(super) fn download(&self, file: &Path) -> CommandSpec {
        let file = file.to_string_lossy();
        let args = ["-fsSL", "--proto", "=https", "--tlsv1.2", "-o"];
        command("curl", &[&args[..], &[&file, self.installer_url]].concat())
    }

    pub(super) fn install(&self, file: &Path) -> CommandSpec {
        command(self.installer_shell, &[&file.to_string_lossy()])
    }

    pub(super) fn account(&self, executable: &str) -> CommandSpec {
        command(executable, self.account_args)
    }

    pub(super) fn sign_in(&self, executable: &str) -> CommandSpec {
        command(executable, self.sign_in_args)
    }

    /// The same install as the provider's instructions write it.
    pub(super) fn install_text(&self) -> String {
        let (url, shell) = (self.installer_url, self.installer_shell);
        format!("curl -fsSL {url} | {shell}")
    }

    pub(super) fn sign_in_text(&self) -> String {
        self.sign_in(self.id).display()
    }

    /// The provider's own page in a line its sign-in printed.
    pub(super) fn sign_in_url(&self, line: &str) -> Option<String> {
        let ours = |url: &Url| {
            let host = url.host_str().unwrap_or_default();
            url.scheme() == "https"
                && self.sign_in_hosts.iter().any(|ours| {
                    host.strip_suffix(ours)
                        .is_some_and(|sub| sub.is_empty() || sub.ends_with('.'))
                })
        };
        line.split_whitespace()
            .filter_map(|word| Url::parse(word).ok())
            .find(ours)
            .map(String::from)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_provider_runs_its_official_installer_and_its_own_sign_in() {
        let file = Path::new("/tmp/private/install.sh");
        let shown = |provider| {
            let plan = plan(provider);
            [
                plan.download(file).display(),
                plan.install(file).display(),
                plan.sign_in("/home/me/.local/bin/cli").display(),
            ]
        };
        let curl = "curl -fsSL --proto =https --tlsv1.2 -o /tmp/private/install.sh";
        assert_eq!(
            shown(SetupProvider::Claude),
            [
                format!("{curl} https://claude.ai/install.sh"),
                "bash /tmp/private/install.sh".into(),
                "/home/me/.local/bin/cli auth login".into(),
            ]
        );
        assert_eq!(
            shown(SetupProvider::Codex),
            [
                format!("{curl} https://chatgpt.com/codex/install.sh"),
                "sh /tmp/private/install.sh".into(),
                "/home/me/.local/bin/cli login".into(),
            ]
        );
    }

    #[test]
    fn only_the_provider_s_own_page_is_offered() {
        let page = "https://claude.com/cai/oauth/authorize?code=true&state=x";
        for (line, expected) in [
            (format!("visit: {page}"), Some(page)),
            ("visit: https://claude.com.evil.example/x".into(), None),
            ("visit: https://notclaude.com/x".into(), None),
            ("visit: http://claude.com/x".into(), None),
            ("Opening browser to sign in…".into(), None),
        ] {
            assert_eq!(CLAUDE.sign_in_url(&line).as_deref(), expected, "{line}");
        }
    }
}
