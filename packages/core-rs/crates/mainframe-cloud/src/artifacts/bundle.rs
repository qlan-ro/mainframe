use std::collections::HashSet;

use axum::http::StatusCode;
use base64::{Engine, engine::general_purpose::STANDARD};

use super::{library, model::Bundle};
use crate::ApiError;

pub(super) fn encode(bundle: &mut Bundle) -> Result<String, ApiError> {
    bundle.title = library::name(&bundle.title)?;
    if !(1..=128).contains(&bundle.files.len()) {
        return Err(ApiError::bad_request(
            "invalid_bundle",
            "Choose between 1 and 128 files.",
        ));
    }
    let mut seen = HashSet::new();
    let mut remaining = 10 * 1024 * 1024usize;
    for file in &bundle.files {
        let path = file.path.as_str();
        if path.len() > 1024
            || path.contains(['\\', ':'])
            || path.chars().any(char::is_control)
            || path.split('/').any(|part| matches!(part, "" | "." | ".."))
            || !seen.insert(path)
        {
            return Err(ApiError::bad_request(
                "invalid_bundle",
                "Invalid or duplicate file path.",
            ));
        }
        let bytes = STANDARD
            .decode(&file.content_base64)
            .map_err(|_| ApiError::bad_request("invalid_bundle", "Invalid base64 file content."))?;
        remaining = remaining.checked_sub(bytes.len()).ok_or_else(|| {
            ApiError::new(
                StatusCode::PAYLOAD_TOO_LARGE,
                "bundle_too_large",
                "Artifact exceeds 10 MiB.",
            )
        })?;
    }
    if !seen.contains(bundle.entrypoint.as_str()) {
        return Err(ApiError::bad_request(
            "invalid_bundle",
            "Include the entrypoint in the artifact.",
        ));
    }
    serde_json::to_string(bundle).map_err(|_| ApiError::internal())
}
