//! The plugin's JSON response envelopes; the error texts are part of the wire
//! contract the Kanban UI matches on.

use axum::extract::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};

use crate::PluginError;

pub(crate) fn json_response(status: StatusCode, body: Value) -> Response {
    (status, Json(body)).into_response()
}

pub(crate) fn error_response(status: StatusCode, error: &str) -> Response {
    json_response(status, json!({ "error": error }))
}

pub(crate) fn bad_request(error: &str) -> Response {
    error_response(StatusCode::BAD_REQUEST, error)
}

pub(super) fn not_found() -> Response {
    error_response(StatusCode::NOT_FOUND, "Not found")
}

pub(crate) fn server_error(err: PluginError) -> Response {
    tracing::error!(error = %err, "database error");
    json_response(
        StatusCode::INTERNAL_SERVER_ERROR,
        json!({ "error": "Internal error" }),
    )
}
