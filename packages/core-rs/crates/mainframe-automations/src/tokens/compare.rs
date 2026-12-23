//! Typed comparator matrix for If blocks. `contains` is polymorphic (text substring / list
//! membership); `is_one_of` is the opposite direction (a scalar operand tested against an array
//! value). An unset token never throws — every comparator evaluates it as false.

use std::cmp::Ordering;

use chrono::{DateTime, FixedOffset, NaiveDate, NaiveDateTime, NaiveTime};

use crate::domain::{Comparator, ConditionMatch, ConditionRow, ConditionValue, ScalarValue};

use super::scope::Scope;
use super::value::{TokenValue, js_number_string};

pub fn evaluate(rows: &[ConditionRow], match_mode: ConditionMatch, scope: &Scope) -> bool {
    match match_mode {
        ConditionMatch::All => rows.iter().all(|row| eval_condition(scope, row)),
        ConditionMatch::Any => rows.iter().any(|row| eval_condition(scope, row)),
    }
}

fn eval_condition(scope: &Scope, row: &ConditionRow) -> bool {
    let Some(operand) = scope.resolve(&row.token) else {
        return false;
    };
    compare(
        &operand,
        row.comparator,
        row.value.as_ref(),
        scope.local_offset(),
    )
}

/// These compare via a single scalar stringify/number coercion — an array
/// operand or value would silently compare by its joined string, so both
/// sides are rejected explicitly rather than coerced.
fn is_scalar_only(comparator: Comparator) -> bool {
    matches!(
        comparator,
        Comparator::Is
            | Comparator::IsNot
            | Comparator::StartsWith
            | Comparator::Eq
            | Comparator::Lt
            | Comparator::Gt
    )
}

fn compare(
    operand: &TokenValue,
    comparator: Comparator,
    value: Option<&ConditionValue>,
    zone: FixedOffset,
) -> bool {
    let operand_is_list = matches!(operand, TokenValue::List(_));
    let value_is_list = matches!(value, Some(ConditionValue::List(_)));
    if is_scalar_only(comparator) && (operand_is_list || value_is_list) {
        return false;
    }
    match comparator {
        Comparator::Is => operand.coerce_to_string() == value_string(value),
        Comparator::IsNot => operand.coerce_to_string() != value_string(value),
        Comparator::StartsWith => operand.coerce_to_string().starts_with(&value_string(value)),
        Comparator::Contains => match operand {
            TokenValue::List(items) => {
                let needle = value_string(value);
                items.iter().any(|item| item.coerce_to_string() == needle)
            }
            _ => operand.coerce_to_string().contains(&value_string(value)),
        },
        Comparator::Eq => order(operand, value, zone) == Some(Ordering::Equal),
        Comparator::Lt => order(operand, value, zone) == Some(Ordering::Less),
        Comparator::Gt => order(operand, value, zone) == Some(Ordering::Greater),
        Comparator::IsEmpty => is_empty(operand),
        Comparator::NotEmpty => !is_empty(operand),
        Comparator::IsOneOf => match value {
            Some(ConditionValue::List(items)) => {
                let operand = operand.coerce_to_string();
                items.iter().any(|item| scalar_string(item) == operand)
            }
            _ => false,
        },
    }
}

/// The authored value's string form. A missing value (unreachable through a
/// validated definition) compares as a sentinel no real operand equals —
/// `is` misses and `is_not` holds, as JS `String(undefined)` would, without
/// reproducing the literal "undefined" string.
fn value_string(value: Option<&ConditionValue>) -> String {
    match value {
        Some(ConditionValue::Text(s)) => s.clone(),
        Some(ConditionValue::Number(n)) => js_number_string(n.as_f64().unwrap_or(f64::NAN)),
        // Only reachable via `contains` (scalar-only comparators bail above);
        // comma-joined, like JS Array.prototype.toString.
        Some(ConditionValue::List(items)) => items
            .iter()
            .map(scalar_string)
            .collect::<Vec<_>>()
            .join(","),
        None => "\u{0}unset\u{0}".to_string(),
    }
}

fn scalar_string(value: &ScalarValue) -> String {
    match value {
        ScalarValue::Text(s) => s.clone(),
        ScalarValue::Number(n) => js_number_string(n.as_f64().unwrap_or(f64::NAN)),
    }
}

/// Orders two numbers, or failing that two dates. `None`, which satisfies no
/// comparator, when the sides are neither.
fn order(
    operand: &TokenValue,
    value: Option<&ConditionValue>,
    zone: FixedOffset,
) -> Option<Ordering> {
    let numeric = operand_number(operand).partial_cmp(&value_number(value));
    if numeric.is_some() {
        return numeric;
    }
    let (TokenValue::Text(operand), Some(ConditionValue::Text(value))) = (operand, value) else {
        return None;
    };
    Some(parse_instant(operand, zone)?.cmp(&parse_instant(value, zone)?))
}

/// RFC 3339, or a date with an optional time read in `zone` (midnight when the
/// time is left out).
fn parse_instant(text: &str, zone: FixedOffset) -> Option<DateTime<FixedOffset>> {
    const LOCAL_FORMATS: [&str; 4] = [
        "%Y-%m-%dT%H:%M:%S%.f",
        "%Y-%m-%dT%H:%M",
        "%Y-%m-%d %H:%M:%S%.f",
        "%Y-%m-%d %H:%M",
    ];
    let text = text.trim();
    if let Ok(instant) = DateTime::parse_from_rfc3339(text) {
        return Some(instant);
    }
    let local = LOCAL_FORMATS
        .iter()
        .find_map(|format| NaiveDateTime::parse_from_str(text, format).ok())
        .or_else(|| {
            let date = NaiveDate::parse_from_str(text, "%Y-%m-%d").ok()?;
            Some(date.and_time(NaiveTime::MIN))
        })?;
    local.and_local_timezone(zone).single()
}

/// JS `Number()` coercion: numeric strings parse, blank is 0, anything else
/// is NaN, which orders against nothing.
fn operand_number(operand: &TokenValue) -> f64 {
    match operand {
        TokenValue::Number(n) => *n,
        TokenValue::Text(s) => js_parse_number(s),
        TokenValue::List(_) | TokenValue::Record(_) => f64::NAN,
    }
}

fn value_number(value: Option<&ConditionValue>) -> f64 {
    match value {
        Some(ConditionValue::Number(n)) => n.as_f64().unwrap_or(f64::NAN),
        Some(ConditionValue::Text(s)) => js_parse_number(s),
        Some(ConditionValue::List(_)) | None => f64::NAN,
    }
}

fn js_parse_number(s: &str) -> f64 {
    let trimmed = s.trim();
    if trimmed.is_empty() {
        return 0.0;
    }
    trimmed.parse::<f64>().unwrap_or(f64::NAN)
}

/// Only lists and text have an emptiness (a record or number is never
/// "empty", so `not_empty` holds for them).
fn is_empty(operand: &TokenValue) -> bool {
    match operand {
        TokenValue::List(items) => items.is_empty(),
        TokenValue::Text(s) => s.is_empty(),
        TokenValue::Number(_) | TokenValue::Record(_) => false,
    }
}
