//! What a name, a host and a value may look like.

use mainframe_automations::credentials::SecretValue;
use mainframe_types::credential::{
    CredentialPurpose, MAX_CREDENTIAL_HOSTS, MAX_CREDENTIAL_NAME_CHARS,
};
use reqwest::Url;

use super::{CredentialFailure, text};
use crate::voice::VoiceKey;

const MAX_VALUE_BYTES: usize = 16 * 1024;

pub(super) fn name(raw: &str) -> Result<String, CredentialFailure> {
    let name = raw.trim();
    let length = name.chars().count();
    let refused = |c| text::is_unseen(c) || text::is_odd_space(c);
    if length == 0
        || length > MAX_CREDENTIAL_NAME_CHARS
        || name.contains("  ")
        || name.chars().any(refused)
    {
        return Err(CredentialFailure::InvalidName);
    }
    Ok(name.to_string())
}

/// A voice key goes into a header as it is, so it has its own form.
pub(super) fn value(
    value: &SecretValue,
    purpose: Option<CredentialPurpose>,
) -> Result<(), CredentialFailure> {
    let length = value.expose().len();
    let fits_voice = || VoiceKey::parse(value.expose().to_string()).is_some();
    if length == 0
        || length > MAX_VALUE_BYTES
        || (purpose == Some(CredentialPurpose::Voice) && !fits_voice())
    {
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
/// `api.example.com` are the same. Another port than 443 stays part of it. A
/// parser drops whitespace and splits off a path, so those are refused before
/// it runs.
fn host(raw: &str) -> Option<String> {
    let raw = raw.trim();
    let (name, port) = raw.split_once(':').unwrap_or((raw, "443"));
    let refused = |c: char| c.is_whitespace() || c.is_control() || "/\\:@?#%*".contains(c);
    if name.is_empty()
        || name.chars().any(refused)
        || port.is_empty()
        || !port.bytes().all(|digit| digit.is_ascii_digit())
    {
        return None;
    }
    address(&Url::parse(&format!("https://{name}:{port}/")).ok()?)
}

/// Where a request to `url` goes, in the spelling of [`hosts`]. Only HTTPS
/// goes anywhere a credential may.
pub(super) fn address(url: &Url) -> Option<String> {
    if url.scheme() != "https" {
        return None;
    }
    let host = url.host_str()?.trim_end_matches('.');
    match url.port() {
        _ if host.is_empty() => None,
        Some(0) => None,
        Some(port) => Some(format!("{host}:{port}")),
        None => Some(host.to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_host_has_one_spelling_and_nothing_but_a_port() {
        for (raw, expected) in [
            ("api.example.com", Some("api.example.com")),
            (" API.Example.com. ", Some("api.example.com")),
            ("bücher.example", Some("xn--bcher-kva.example")),
            ("192.168.1.4", Some("192.168.1.4")),
            ("https://api.example.com", None),
            ("api.example.com:443", Some("api.example.com")),
            ("API.example.com:08443", Some("api.example.com:8443")),
            ("api.example.com:", None),
            ("api.example.com:0", None),
            ("api.example.com:+8443", None),
            ("api.example.com:80:443", None),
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
    fn a_name_shows_everything_it_contains() {
        for shown in ["Büro API", "名前 1", "مفتاح", "Key 🔑"] {
            assert_eq!(name(shown).unwrap(), shown);
        }
        for hidden in [
            '\u{202e}',
            '\u{2066}',
            '\u{200b}',
            '\u{200d}',
            '\u{200f}',
            '\u{ad}',
            '\u{61c}',
            '\u{2060}',
            '\u{feff}',
            '\u{2028}',
            '\u{3164}',
            '\u{2800}',
            '\u{a0}',
            '\u{1680}',
            '\u{2000}',
            '\u{200a}',
            '\u{202f}',
            '\u{205f}',
            '\u{3000}',
            '\u{fe0f}',
            '\u{e0041}',
            '\n',
        ] {
            for raw in [format!("Ex{hidden}ample"), format!("{hidden}Example")] {
                let kept = name(&raw).is_ok_and(|name| name.contains(hidden));
                assert!(!kept, "{:?}", hidden.escape_unicode());
            }
        }
        assert!(name("Release  API").is_err(), "two spaces look like one");
    }

    #[test]
    fn an_address_is_https_and_names_every_port_but_443() {
        for (url, expected) in [
            ("https://API.example.com/v1?q=1", Some("api.example.com")),
            ("https://api.example.com.:443/", Some("api.example.com")),
            (
                "https://api.example.com:8443/",
                Some("api.example.com:8443"),
            ),
            ("http://api.example.com/", None),
            ("http://api.example.com:443/", None),
        ] {
            let url = Url::parse(url).unwrap();
            assert_eq!(address(&url).as_deref(), expected, "{url}");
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
