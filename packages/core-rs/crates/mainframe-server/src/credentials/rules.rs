//! What a name, a host and a value may look like.

use mainframe_automations::credentials::SecretValue;
use mainframe_types::credential::{MAX_CREDENTIAL_HOSTS, MAX_CREDENTIAL_NAME_CHARS};
use reqwest::Url;

use super::CredentialFailure;

const MAX_VALUE_BYTES: usize = 16 * 1024;

pub(super) fn name(raw: &str) -> Result<String, CredentialFailure> {
    let name = raw.trim();
    let length = name.chars().count();
    if length == 0 || length > MAX_CREDENTIAL_NAME_CHARS || name.chars().any(char::is_control) {
        return Err(CredentialFailure::InvalidName);
    }
    Ok(name.to_string())
}

pub(super) fn value(value: &SecretValue) -> Result<(), CredentialFailure> {
    let length = value.expose().len();
    if length == 0 || length > MAX_VALUE_BYTES {
        return Err(CredentialFailure::InvalidValue);
    }
    Ok(())
}

/// The hosts in one spelling, sorted, without repeats.
pub(super) fn hosts(raw: &[String]) -> Result<Vec<String>, CredentialFailure> {
    let mut hosts = raw
        .iter()
        .map(|raw| host(raw).ok_or(CredentialFailure::InvalidHosts))
        .collect::<Result<Vec<_>, _>>()?;
    hosts.sort();
    hosts.dedup();
    if hosts.is_empty() || hosts.len() > MAX_CREDENTIAL_HOSTS {
        return Err(CredentialFailure::InvalidHosts);
    }
    Ok(hosts)
}

/// One exact host as a URL parser reads it, so `API.Example.com.` and
/// `api.example.com` are the same. A parser drops whitespace and splits off
/// a port or path, so those are refused before it runs.
pub(super) fn host(raw: &str) -> Option<String> {
    let raw = raw.trim().trim_end_matches('.');
    let refused = |c: char| c.is_whitespace() || c.is_control() || "/\\:@?#%*".contains(c);
    if raw.is_empty() || raw.chars().any(refused) {
        return None;
    }
    let url = Url::parse(&format!("https://{raw}/")).ok()?;
    url.host_str().map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_host_has_one_spelling_and_nothing_but_a_host() {
        for (raw, expected) in [
            ("api.example.com", Some("api.example.com")),
            (" API.Example.com. ", Some("api.example.com")),
            ("bücher.example", Some("xn--bcher-kva.example")),
            ("192.168.1.4", Some("192.168.1.4")),
            ("https://api.example.com", None),
            ("api.example.com:8443", None),
            ("api.example.com/v1", None),
            ("user@api.example.com", None),
            ("*.example.com", None),
            ("exam\nple.com", None),
            ("", None),
            (".", None),
        ] {
            assert_eq!(host(raw).as_deref(), expected, "{raw:?}");
        }
    }

    #[test]
    fn hosts_are_sorted_without_repeats_and_never_empty() {
        let list = |raw: &[&str]| hosts(&raw.iter().map(|h| (*h).into()).collect::<Vec<_>>());
        assert_eq!(
            list(&["b.com", "A.com", "a.com"]).unwrap(),
            ["a.com", "b.com"]
        );
        assert!(list(&[]).is_err());
        assert!(list(&["a.com", "b.com/x"]).is_err());
    }
}
