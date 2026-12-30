//! Takes stored credential values out of text that is kept or shown. A value can get into a step
//! by another way than its credential field: a person typed it, or an earlier step printed it.

use std::ops::Range;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, utf8_percent_encode};
use serde_json::Value;
use zeroize::Zeroizing;

use super::{CredentialError, CredentialStore, Credentials};

pub(crate) const MASK: &str = "••••••";
/// A cut reply can end in the first characters of a value. Shorter ones say nothing.
const MIN_FRAGMENT: usize = 4;
const ENCODED: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'~');

/// Every form the stored values can take in a text. No `Debug`: it holds them in the clear.
pub struct SecretMask {
    forms: Vec<Zeroizing<String>>,
}

impl SecretMask {
    /// For everything `store` holds. An error when one value cannot be read.
    pub async fn of_store(store: &dyn CredentialStore) -> Result<Self, CredentialError> {
        let mut stored = Vec::new();
        for label in store.labels().await {
            stored.extend(store.get(&label).await?);
        }
        Ok(Self::new(&stored))
    }

    pub fn is_in(&self, text: &str) -> bool {
        self.forms.iter().any(|form| text.contains(form.as_str()))
    }

    pub(crate) fn new<'c>(credentials: impl IntoIterator<Item = &'c Credentials>) -> Self {
        let mut forms: Vec<Zeroizing<String>> = Vec::new();
        for creds in credentials {
            let extra = creds.extra.iter().flat_map(|extra| extra.values());
            let values = [Some(&creds.token), creds.refresh_token.as_ref()];
            for value in values.into_iter().flatten().chain(extra) {
                forms.extend(forms_of(value.trim()));
            }
        }
        Self { forms }
    }

    pub fn text(&self, text: &str) -> String {
        let mut out = String::new();
        let mut cursor = 0;
        for range in self.ranges(text) {
            out.push_str(&text[cursor..range.start]);
            out.push_str(MASK);
            cursor = range.end;
        }
        out.push_str(&text[cursor..]);
        out
    }

    pub(crate) fn json(&self, value: &Value) -> Value {
        match value {
            Value::String(text) => Value::String(self.text(text)),
            Value::Array(items) => items.iter().map(|item| self.json(item)).collect(),
            Value::Object(fields) => fields
                .iter()
                .map(|(key, value)| (self.text(key), self.json(value)))
                .collect::<serde_json::Map<_, _>>()
                .into(),
            other => other.clone(),
        }
    }

    /// Where a value stands in `text`, in order and without overlaps.
    pub(crate) fn ranges(&self, text: &str) -> Vec<Range<usize>> {
        let mut found: Vec<Range<usize>> = Vec::new();
        for form in &self.forms {
            // One byte on, not one match on: two copies can overlap.
            let mut from = 0;
            while let Some(at) = text[from..].find(form.as_str()) {
                let start = from + at;
                found.push(start..start + form.len());
                from = start + text[start..].chars().next().map_or(1, char::len_utf8);
            }
            found.extend(cut_at_end(text, form));
            found.extend(cut_at_start(text, form));
        }
        found.sort_by_key(|range| range.start);
        let mut merged: Vec<Range<usize>> = Vec::new();
        for range in found {
            match merged.last_mut() {
                Some(last) if range.start <= last.end => last.end = last.end.max(range.end),
                _ => merged.push(range),
            }
        }
        merged
    }
}

fn forms_of(value: &str) -> Vec<Zeroizing<String>> {
    if value.is_empty() {
        return Vec::new();
    }
    let quoted = Value::String(value.to_string()).to_string();
    let percent = utf8_percent_encode(value, ENCODED).to_string();
    let mut forms = vec![
        value.to_string(),
        quoted[1..quoted.len() - 1].to_string(),
        lowercase_escapes(&percent),
        percent,
    ];
    forms.extend(base64_cores(value));
    let kept = forms.into_iter().filter(|form| !form.is_empty());
    kept.map(Zeroizing::new).collect()
}

/// `%2F` as `%2f`, with the rest of the text as it is.
fn lowercase_escapes(text: &str) -> String {
    let mut pieces = text.split('%');
    let first = pieces.next().unwrap_or_default().to_string();
    pieces.fold(first, |out, piece| {
        let (escape, rest) = piece.split_at(2);
        format!("{out}%{}{rest}", escape.to_ascii_lowercase())
    })
}

/// The part of the base64 text that is the same whatever stands before and after the value, as in
/// the `user:token` of a Basic header. One per position in a group of three bytes.
fn base64_cores(value: &str) -> impl Iterator<Item = String> {
    (0..3usize).filter_map(move |before| {
        let mut bytes = vec![0; before];
        bytes.extend_from_slice(value.as_bytes());
        let whole = bytes.len() / 3 * 4;
        let encoded = STANDARD.encode(&bytes);
        let start = [0, 2, 3][before];
        let core = encoded.get(start..whole)?;
        (core.len() >= MIN_FRAGMENT * 2).then(|| core.to_string())
    })
}

fn cut_at_end(text: &str, form: &str) -> Option<Range<usize>> {
    let end = text.trim_end_matches('…').len();
    let lengths = form.char_indices().map(|(at, _)| at).rev();
    lengths
        .take_while(|length| *length >= MIN_FRAGMENT)
        .find(|length| text[..end].ends_with(&form[..*length]))
        .map(|length| end - length..end)
}

/// A command's error keeps only the end of what it printed, after a short sentence of ours.
fn cut_at_start(text: &str, form: &str) -> Option<Range<usize>> {
    let start = text.find(": ")? + 2;
    let mut starts = form.char_indices().map(|(at, _)| at).skip(1);
    starts
        .find(|at| form.len() - at >= MIN_FRAGMENT && text[start..].starts_with(&form[*at..]))
        .map(|at| start..start + form.len() - at)
}

#[cfg(test)]
#[path = "mask_tests.rs"]
mod tests;
