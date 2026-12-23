//! Repository addresses that may travel between workers: https or ssh only,
//! without credentials, and never a value Git could read as an option.

use std::path::Path;

use url::Url;

use super::exec::{MoveGit, is_exit_one};
use super::repo::Scratch;
use super::{ContinuationError, ContinuationResult};

/// An https or ssh address with any credentials removed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RemoteAddress(String);

/// The checkout's remote, as another worker may clone it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SourceRemote {
    pub name: String,
    pub address: RemoteAddress,
}

fn refused(reason: &'static str) -> ContinuationError {
    ContinuationError::UnsupportedRemote(reason)
}

const NOT_ALLOWED: &str = "use an https or ssh address";
const UNSAFE: &str = "it contains characters Git could misread";

fn plain(text: &str) -> bool {
    !text.is_empty()
        && !text.starts_with('-')
        && text
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_'))
}

fn plain_host(host: &str) -> bool {
    let address = host.strip_prefix('[').and_then(|h| h.strip_suffix(']'));
    match address {
        Some(v6) => v6.parse::<std::net::Ipv6Addr>().is_ok(),
        None => plain(host),
    }
}

impl RemoteAddress {
    pub fn parse(raw: &str) -> ContinuationResult<Self> {
        let raw = raw.trim();
        if raw.is_empty()
            || raw.starts_with('-')
            || raw.contains("::")
            || raw.contains('\\')
            || raw.chars().any(|c| c.is_control() || c.is_whitespace())
        {
            return Err(refused(UNSAFE));
        }
        if raw.contains("://") {
            Self::from_url(raw)
        } else {
            Self::from_scp(raw)
        }
    }

    fn from_url(raw: &str) -> ContinuationResult<Self> {
        let mut url = Url::parse(raw).map_err(|_| refused(NOT_ALLOWED))?;
        let ssh = match url.scheme() {
            "https" => false,
            "ssh" => true,
            _ => return Err(refused(NOT_ALLOWED)),
        };
        if !url.host_str().is_some_and(plain_host) || url.path().starts_with("/-") {
            return Err(refused(UNSAFE));
        }
        if url.path().len() < 2 {
            return Err(refused("it names no repository"));
        }
        let keep_user = ssh && !url.username().is_empty();
        if keep_user && !plain(url.username()) {
            return Err(refused(UNSAFE));
        }
        let failed = |()| refused(NOT_ALLOWED);
        url.set_password(None).map_err(failed)?;
        if !keep_user {
            url.set_username("").map_err(failed)?;
        }
        url.set_query(None);
        url.set_fragment(None);
        Ok(Self(url.into()))
    }

    /// `[user@]host:path`, which Git runs over ssh.
    fn from_scp(raw: &str) -> ContinuationResult<Self> {
        let (login, path) = raw.split_once(':').ok_or_else(|| refused(NOT_ALLOWED))?;
        if login.contains('/') {
            return Err(refused(NOT_ALLOWED));
        }
        let (user, host) = match login.split_once('@') {
            Some((user, host)) => (Some(user), host),
            None => (None, login),
        };
        // An `@` after the colon means the part before it was `user:password`.
        let safe = plain(host)
            && user.is_none_or(plain)
            && !path.is_empty()
            && !path.starts_with('-')
            && !path.contains('@');
        if !safe {
            return Err(refused(UNSAFE));
        }
        Ok(Self(raw.to_owned()))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// The remote another worker would clone: the checked out branch's own, else
/// `origin`, else the only one. `None` when the checkout has no such remote.
pub async fn source_remote(root: &Path) -> ContinuationResult<Option<SourceRemote>> {
    let scratch = Scratch::new()?;
    let git = MoveGit::new(root, &scratch.hooks());
    super::repo::inspect(&git, root).await?;
    let Some(name) = remote_name(&git).await? else {
        return Ok(None);
    };
    let url = git.text(&["remote", "get-url", "--", &name]).await?;
    Ok(Some(SourceRemote {
        name,
        address: RemoteAddress::parse(url.lines().next().unwrap_or_default())?,
    }))
}

pub(super) async fn remote_name(git: &MoveGit) -> ContinuationResult<Option<String>> {
    let listed = git.text(&["remote"]).await?;
    let names: Vec<&str> = listed.lines().collect();
    let tracked = tracked_remote(git).await?;
    let name = tracked
        .as_deref()
        .filter(|name| names.contains(name))
        .or_else(|| names.iter().copied().find(|name| *name == "origin"))
        .or_else(|| (names.len() == 1).then(|| names[0]));
    Ok(name.map(str::to_owned))
}

async fn tracked_remote(git: &MoveGit) -> ContinuationResult<Option<String>> {
    let Some(branch) = super::review::branch(git).await else {
        return Ok(None);
    };
    let key = format!("branch.{branch}.remote");
    match git.text(&["config", "--get", &key]).await {
        Ok(name) => Ok(Some(name.trim().to_owned())),
        Err(error) if is_exit_one(&error) => Ok(None),
        Err(error) => Err(error.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_https_and_ssh_addresses_without_their_credentials() {
        for (raw, kept) in [
            (
                "https://james:s3cret@example.com/team/app.git?token=abc#x",
                "https://example.com/team/app.git",
            ),
            ("https://s3cret@example.com/app", "https://example.com/app"),
            (
                "ssh://git:s3cret@example.com:2222/team/app.git",
                "ssh://git@example.com:2222/team/app.git",
            ),
            (
                "git@example.com:team/app.git",
                "git@example.com:team/app.git",
            ),
            ("example.com:app", "example.com:app"),
        ] {
            assert_eq!(RemoteAddress::parse(raw).unwrap().as_str(), kept);
        }
    }

    #[test]
    fn refuses_other_transports_and_anything_git_could_read_as_an_option() {
        for raw in [
            "",
            "--upload-pack=touch /tmp/x",
            "http://example.com/app",
            "file:///srv/app",
            "/srv/app",
            "../app",
            "git://example.com/app",
            "ext::sh -c touch",
            "ext::sh",
            "ssh://-oProxyCommand=x/app",
            "ssh://-l@example.com/app",
            "ssh://example.com/-app",
            "-oProxyCommand=x:app",
            "git@-oProxyCommand=x:app",
            "git@example.com:-app",
            "james:s3cret@example.com:app",
            "https://example.com",
            "https://example.com/a b",
            "https://example.com/a\nb",
            "C:\\repo",
        ] {
            assert!(RemoteAddress::parse(raw).is_err(), "{raw:?}");
        }
    }
}
