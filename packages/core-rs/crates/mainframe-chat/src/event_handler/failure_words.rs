//! The words of an error line: names of credentials, and what may follow one.

/// Part of the name of a credential, wherever it stands in a word.
const NAMES: [&str; 12] = [
    "passw",
    "passphrase",
    "passcode",
    "pwd",
    "secret",
    "bearer",
    "authorization",
    "cookie",
    "credential",
    "signature",
    "sessionid",
    "oauth",
];
/// Names only as a word of their own, or as one part of a camelCase word.
const SHORT_NAMES: [&str; 12] = [
    "auth", "pass", "pin", "otp", "jwt", "sid", "psk", "pat", "cred", "creds", "basic", "digest",
];
/// Before "tokens", these make it an amount of text.
const AMOUNTS: [&str; 9] = [
    "max", "maximum", "min", "input", "output", "total", "many", "context", "more",
];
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
/// Ids and model names are made of shorter runs.
const OPAQUE_RUN: usize = 20;
const OPAQUE_LETTERS: usize = 32;

const OPENING: &[char] = &['"', '\'', '`', '(', '[', '<', '\\', '/'];
const CLOSING: &[char] = &[
    '"', '\'', '`', ')', ']', '>', '\\', ',', '.', ';', '\u{2026}',
];
const JOINTS: &[char] = &['-', '_'];

/// The only words shown after the name of a credential. A word missing here hides the rest of its line.
#[rustfmt::skip]
const PLAIN: &[&str] = &[
    "a", "access", "again", "already", "an", "and", "any", "api", "are", "aren't", "auth",
    "authorization", "available", "be", "bearer", "been", "being", "belongs", "but", "by", "can",
    "can't", "cannot", "check", "configured", "cookie", "could", "couldn't", "credential",
    "credentials", "current", "denied", "did", "didn't", "disabled", "does", "doesn't", "empty",
    "environment", "error", "exceeded", "existing", "expired", "external", "failed", "failure",
    "file", "fix", "for", "found", "from", "given", "has", "hasn't", "have", "haven't", "header",
    "id", "if", "in", "incorrect", "invalid", "is", "isn't", "it", "it's", "key", "keys", "limit",
    "log", "login", "longer", "malformed", "may", "missing", "must", "name", "needed", "needs",
    "new", "no", "not", "oauth", "obtain", "of", "on", "one", "or", "password", "please",
    "provided", "reached", "read", "refresh", "refused", "rejected", "required", "revoked", "run",
    "secret", "set", "sign", "supplied", "supported", "that", "the", "then", "this", "to", "token",
    "tokens", "try", "unavailable", "unset", "used", "valid", "variable", "was", "wasn't", "were",
    "weren't", "with", "wrong", "you", "your",
];

/// Letters and digits without a break.
pub(super) struct Run<'a> {
    pub start: usize,
    pub text: &'a str,
}

fn runs(word: &str) -> impl Iterator<Item = Run<'_>> {
    let mut at = 0;
    std::iter::from_fn(move || {
        let start = at + word[at..].find(char::is_alphanumeric)?;
        let rest = &word[start..];
        let end = rest.find(|c: char| !c.is_alphanumeric());
        at = start + end.unwrap_or(rest.len());
        let text = &word[start..at];
        Some(Run { start, text })
    })
}

/// Whether one part of a camelCase word is a short name.
fn holds_short_name(run: &str) -> bool {
    let mut start = 0;
    let mut lower = false;
    let known = |part: &str| {
        let part = part.trim_end_matches(char::is_numeric);
        SHORT_NAMES
            .iter()
            .any(|name| part.eq_ignore_ascii_case(name))
    };
    for (at, c) in run.char_indices() {
        if lower && c.is_uppercase() {
            if known(&run[start..at]) {
                return true;
            }
            start = at;
        }
        lower = c.is_lowercase();
    }
    known(&run[start..])
}

fn is_name(run: &str) -> bool {
    let text = run.to_lowercase();
    let key = text.contains("key") && !text.contains("keyboard") && !text.contains("keyword");
    let token = text.contains("token") && !text.contains("tokeniz");
    let pass = text.ends_with("pass") && text != "bypass";
    key || token || pass || NAMES.iter().any(|name| text.contains(name)) || holds_short_name(run)
}

/// The first name of a credential in `word`.
pub(super) fn name_in<'a>(word: &'a str, before: &str) -> Option<Run<'a>> {
    let amount = counts_tokens(word, before);
    runs(word).find(|run| is_name(run.text) && !(amount && is_tokens(run.text)))
}

fn is_tokens(run: &str) -> bool {
    run.eq_ignore_ascii_case("token") || run.eq_ignore_ascii_case("tokens")
}

/// "200,000 tokens", "max_tokens" or "output token". "401 token" names a credential.
pub(super) fn counts_tokens(word: &str, before: &str) -> bool {
    let amount = |run: &str| AMOUNTS.iter().any(|name| run.eq_ignore_ascii_case(name));
    let digits = |run: &str| {
        let number = run.trim_end_matches(['k', 'K', 'm', 'M']);
        !number.is_empty() && number.chars().all(|c| c.is_ascii_digit())
    };
    let mut last = runs(before).last().map_or("", |run| run.text);
    for run in runs(word) {
        if is_tokens(run.text) {
            return amount(last) || (run.text.ends_with(['s', 'S']) && digits(last));
        }
        last = run.text;
    }
    false
}

/// Whether `text` says nothing but plain words. `names` when it ends the word that names the
/// credential, as "_ID" does.
pub(super) fn reads_plain(text: &str, names: bool) -> bool {
    let text = text.strip_suffix(['!', '?']).unwrap_or(text);
    let text = text.trim_start_matches(OPENING).trim_end_matches(CLOSING);
    let plain = |part: &str| {
        let part = part.to_lowercase().replace('\u{2019}', "'");
        PLAIN.contains(&&*part) || (names && part.is_empty())
    };
    text.split(|c| c == '/' || (names && JOINTS.contains(&c)))
        .all(plain)
}

/// Letters among digits, or a login: too odd to show beside the name of a credential.
pub(super) fn is_odd(word: &str) -> bool {
    let inside = word.trim_end_matches([':', ',', '.', ';']);
    inside.contains([':', '@']) || runs(word).any(|run| mixes(run.text) && !is_version(run.text))
}

fn mixes(run: &str) -> bool {
    run.contains(char::is_numeric) && run.contains(char::is_alphabetic)
}

fn is_version(run: &str) -> bool {
    let digits = run.strip_prefix(['v', 'V']);
    digits.is_some_and(|digits| digits.chars().all(|c| c.is_ascii_digit()))
}

pub(super) fn is_number(word: &str) -> bool {
    word.starts_with(|c: char| c.is_ascii_digit())
        && word
            .chars()
            .all(|c| c.is_ascii_digit() || ",._".contains(c))
}

pub(super) fn is_opaque(word: &str) -> bool {
    let prefixed = |part: &str| SECRET_PREFIXES.iter().any(|start| part.starts_with(start));
    word.split(|c: char| !c.is_alphanumeric() && !JOINTS.contains(&c))
        .any(prefixed)
        || runs(word).any(|Run { text, .. }| {
            let length = text.chars().filter(char::is_ascii_alphanumeric).count();
            length >= OPAQUE_LETTERS || (length >= OPAQUE_RUN && mixes(text))
        })
}
