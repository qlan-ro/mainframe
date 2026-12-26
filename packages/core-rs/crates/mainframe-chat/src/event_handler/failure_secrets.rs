//! Takes keys, logins and named header values out of one line of error text.

use mainframe_types::chat_text::with_ellipsis;
use std::borrow::Cow;

/// How a header or setting that holds a secret ends.
const SECRET_NAMES: [&str; 13] = [
    "bearer",
    "authorization",
    "cookie",
    "api-key",
    "api_key",
    "api key",
    "apikey",
    "-token",
    "_token",
    "access token",
    "password",
    "passwd",
    "secret",
];
/// Names how an `Authorization` value is written, and stands before it.
const SCHEMES: [&str; 5] = ["bearer", "basic", "digest", "token", "apikey"];
const SECRET_PREFIXES: [&str; 14] = [
    "sk-",
    "sk_",
    "rk_",
    "ghp_",
    "gho_",
    "ghu_",
    "ghs_",
    "ghr_",
    "github_pat_",
    "glpat-",
    "xox",
    "AKIA",
    "AIza",
    "eyJ",
];
const SHORTEST_TOKEN: usize = 12;
/// Ids and model names are made of shorter runs.
const OPAQUE_RUN: usize = 20;
const HIDDEN: &str = "\u{2026}";
const SEPARATORS: [char; 2] = [':', '='];

pub(super) fn without_secrets(line: &str) -> String {
    let mut masker = Masker::default();
    let words = line.split_whitespace();
    let words = words.filter_map(|word| masker.word(word));
    words.collect::<Vec<_>>().join(" ")
}

/// What the words so far say about the next one.
#[derive(Default)]
enum Next {
    #[default]
    Text,
    /// It may be the separator after a secret's name.
    Named,
    Value {
        scheme: bool,
    },
    /// The rest of a value, up to this quote.
    Quoted(char),
    /// Another `name=value` of a cookie or a digest.
    More,
}

#[derive(Default)]
struct Masker {
    next: Next,
    /// The word before, since "API key" is two.
    before: String,
}

impl Masker {
    /// The word as it may be shown, or `None` when an earlier mark stands for it.
    fn word<'a>(&mut self, word: &'a str) -> Option<Cow<'a, str>> {
        let bare = bare(word);
        let lower = bare.to_ascii_lowercase();
        let before = std::mem::replace(&mut self.before, lower.clone());
        match std::mem::take(&mut self.next) {
            Next::Quoted(quote) => {
                self.next = match word.rsplit_once(quote) {
                    Some((_, rest)) => after_value(rest),
                    None => Next::Quoted(quote),
                };
                return None;
            }
            Next::More if word.contains('=') => {
                self.next = after_value(word);
                return None;
            }
            Next::Value { scheme } if bare.is_empty() => {
                self.next = Next::Value { scheme };
                return Some(word.into());
            }
            Next::Value { scheme: true } if SCHEMES.contains(&&*lower) => {
                self.next = Next::Value { scheme: false };
                return Some(word.into());
            }
            Next::Value { .. } => return Some(self.hide(word, bare)),
            Next::Named if word.starts_with(SEPARATORS) => return Some(self.assigned(word, 1)),
            Next::Named if has_letters_and_digits(bare) => return Some(self.hide(word, bare)),
            _ => {}
        }
        Some(self.text(word, bare, &format!("{before} {lower}")))
    }

    fn text<'a>(&mut self, word: &'a str, bare: &str, phrase: &str) -> Cow<'a, str> {
        if is_token(bare) {
            return word.replacen(bare, HIDDEN, 1).into();
        }
        let before = &phrase[..phrase.len() - bare.len()];
        let named = word.match_indices(SEPARATORS).find(|(at, _)| {
            let name = self::bare(&word[..*at]).to_ascii_lowercase();
            is_secret_name(&format!("{before}{name}")) && !word[..*at].contains("://")
        });
        if let Some((at, _)) = named {
            return self.assigned(word, at + 1);
        }
        if let Some(address) = without_login(word) {
            return address.into();
        }
        if phrase.ends_with(" bearer") {
            self.next = Next::Value { scheme: false };
        } else if is_secret_name(phrase) && !word.ends_with(['.', ',', ';', ')']) {
            self.next = Next::Named;
        }
        word.into()
    }

    /// The value starts at `at`, or in the next word when nothing is left here.
    fn assigned<'a>(&mut self, word: &'a str, at: usize) -> Cow<'a, str> {
        let value = bare(&word[at..]).to_ascii_lowercase();
        if value.is_empty() || SCHEMES.contains(&&*value) {
            let scheme = value.is_empty();
            self.next = Next::Value { scheme };
            return word.into();
        }
        self.next = after_value(&word[at..]);
        with_ellipsis(&word[..at]).into()
    }

    fn hide<'a>(&mut self, word: &'a str, bare: &str) -> Cow<'a, str> {
        self.next = after_value(word);
        word.replacen(bare, HIDDEN, 1).into()
    }
}

fn after_value(value: &str) -> Next {
    let quote = value.find(['"', '\'', '`']).map(|at| value[at..].chars());
    match quote.and_then(|mut rest| rest.next()) {
        Some(quote) if value.matches(quote).count() % 2 == 1 => Next::Quoted(quote),
        _ if value.ends_with([';', ',']) => Next::More,
        _ => Next::Text,
    }
}

fn bare(word: &str) -> &str {
    word.trim_matches(|c: char| !c.is_alphanumeric())
}

fn is_secret_name(phrase: &str) -> bool {
    SECRET_NAMES.iter().any(|name| phrase.ends_with(name))
}

fn has_letters_and_digits(run: &str) -> bool {
    run.contains(|c: char| c.is_ascii_digit()) && run.contains(|c: char| c.is_ascii_alphabetic())
}

fn is_token(word: &str) -> bool {
    let opaque = |run: &str| run.len() >= OPAQUE_RUN && has_letters_and_digits(run);
    let known = word.len() >= SHORTEST_TOKEN && SECRET_PREFIXES.iter().any(|p| word.starts_with(p));
    known || word.split(|c: char| !c.is_ascii_alphanumeric()).any(opaque)
}

/// An address without its login and its query.
fn without_login(word: &str) -> Option<String> {
    let (scheme, rest) = word.split_once("://")?;
    let end = rest.find(['?', '#']).unwrap_or(rest.len());
    let host = rest[..end].find('/').unwrap_or(end);
    let start = rest[..host].rfind('@').map_or(0, |at| at + 1);
    Some(format!("{scheme}://{}", &rest[start..end]))
}
