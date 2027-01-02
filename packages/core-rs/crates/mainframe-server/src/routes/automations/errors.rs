use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use mainframe_automations::EngineError;
use mainframe_automations::error::StoreError;
use serde_json::json;

use crate::respond::fail;
use crate::routes::automation_admin::storage_failed;

/// EngineError → WS4 envelope. Validation carries the structured
/// `errors: [{stepId, message}]` array beside the standard envelope.
pub(crate) fn engine_error(err: EngineError) -> Response {
    match err {
        EngineError::ChatCleanup => fail(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
        EngineError::Store(StoreError::AutomationChanged) | EngineError::NewRun => {
            fail(StatusCode::CONFLICT, err.to_string())
        }
        EngineError::Validation { errors } => (
            StatusCode::BAD_REQUEST,
            Json(json!({
                "success": false,
                "error": errors.iter().map(|e| e.message.clone()).collect::<Vec<_>>().join("; "),
                "errors": errors,
            })),
        )
            .into_response(),
        EngineError::Store(StoreError::NotFound { kind, .. }) => {
            let what = if kind == "automation run" {
                "run"
            } else {
                kind
            };
            fail(StatusCode::NOT_FOUND, format!("{what} not found"))
        }
        EngineError::Store(err) => fail(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
        EngineError::Credential(err) => storage_failed(
            "use",
            "webhook secret",
            &err,
            "failed to reach the credential store",
        ),
    }
}
