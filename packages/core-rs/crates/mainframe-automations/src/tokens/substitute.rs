//! Chip-text rendering: `{token}` parts resolve through the scope, string
//! parts have their `$name` refs substituted, and both coerce (unset → empty
//! string).

use crate::domain::{ChipPart, TOKEN_STEP_CURRENT, TokenRef};

use super::scope::{Scope, dig};
use super::value::TokenValue;
use super::variables::{NameMap, NameTarget, extract_variable_refs};

pub fn render(parts: &[ChipPart], scope: &Scope<'_>, names: &NameMap) -> String {
    let pieces = render_pieces(parts, scope, names).into_iter();
    pieces
        .map(|piece| match piece {
            Piece::Text(text) => text,
            Piece::Missing(_) => String::new(),
        })
        .collect()
}

/// One piece of a rendered text.
#[derive(Debug, PartialEq)]
pub(crate) enum Piece {
    Text(String),
    /// Nothing stands here, because this token has no value.
    Missing(TokenRef),
}

pub(crate) fn render_pieces(parts: &[ChipPart], scope: &Scope<'_>, names: &NameMap) -> Vec<Piece> {
    let pieces = parts.iter().flat_map(|part| match part {
        ChipPart::Text(text) => variable_pieces(text, scope, names),
        ChipPart::Token { token } => vec![piece_of(scope.resolve(token), token)],
    });
    pieces.collect()
}

fn piece_of(value: Option<TokenValue>, token: &TokenRef) -> Piece {
    match value.map(|value| value.coerce_to_string()) {
        Some(text) if !text.is_empty() => Piece::Text(text),
        _ => Piece::Missing(token.clone()),
    }
}

/// Substitutes `$name` / `$name.path`. A name that is not in scope stays
/// literal (the user typed a `$` that means nothing here); a resolved name
/// with a failed dig renders empty, exactly as a field-dug token does.
fn variable_pieces(text: &str, scope: &Scope<'_>, names: &NameMap) -> Vec<Piece> {
    let mut out = Vec::new();
    let mut cursor = 0;
    for variable in extract_variable_refs(text) {
        let Some(target) = names.get(&variable.name) else {
            continue;
        };
        out.push(Piece::Text(text[cursor..variable.start].to_string()));
        let mut token = target_ref(target);
        let mut value = scope.resolve(&token);
        if !variable.path.is_empty() {
            let field = variable.path.join(".");
            value = value.and_then(|value| dig(&value, &field));
            token.field = Some(field);
        }
        out.push(piece_of(value, &token));
        cursor = variable.end;
    }
    out.push(Piece::Text(text[cursor..].to_string()));
    out
}

fn target_ref(target: &NameTarget) -> TokenRef {
    match target {
        NameTarget::Ref(token) => token.clone(),
        NameTarget::CurrentItem => TokenRef {
            step_id: TOKEN_STEP_CURRENT.to_string(),
            output: "item".to_string(),
            field: None,
        },
    }
}
