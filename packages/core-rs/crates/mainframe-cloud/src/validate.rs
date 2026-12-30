use serde::{Deserialize, Deserializer};

use crate::error::ApiError;

pub(crate) const NAME_MAX: usize = 200;
pub(crate) const TITLE_MAX: usize = 500;
pub(crate) const TEXT_MAX: usize = 50_000;
const ID_MAX: usize = 128;

/// Trims `value` and requires it to be non-empty and at most `max` characters.
pub(crate) fn required_text(field: &str, value: &str, max: usize) -> Result<String, ApiError> {
    let value = value.trim();
    if value.is_empty() {
        return Err(ApiError::bad_request(
            "invalid_request",
            format!("{field} is required."),
        ));
    }
    bounded_text(field, value, max)
}

pub(crate) fn bounded_text(field: &str, value: &str, max: usize) -> Result<String, ApiError> {
    if value.chars().count() > max {
        return Err(ApiError::bad_request(
            "invalid_request",
            format!("{field} is longer than {max} characters."),
        ));
    }
    Ok(value.to_owned())
}

/// Client-chosen IDs: project IDs and request IDs.
pub(crate) fn client_id(field: &str, value: &str) -> Result<String, ApiError> {
    let valid = !value.is_empty()
        && value.len() <= ID_MAX
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.' | ':'));
    if valid {
        Ok(value.to_owned())
    } else {
        Err(ApiError::bad_request(
            "invalid_request",
            format!("{field} is not a valid ID."),
        ))
    }
}

pub(crate) fn present<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<Option<String>>, D::Error> {
    Option::<String>::deserialize(deserializer).map(Some)
}
