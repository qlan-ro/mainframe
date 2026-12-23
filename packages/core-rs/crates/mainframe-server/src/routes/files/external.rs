use super::*;
use crate::bounded_read::{self, MIB, ReadError, TEXT_LIMIT};
use crate::own_files::refused;
use crate::respond::ApiError;

pub(super) enum Source {
    Project { contained: bool },
    External,
}

pub(super) async fn read_file(
    path: impl AsRef<std::path::Path>,
    display_path: &str,
    is_base64: bool,
    source: Source,
) -> Response {
    let external = matches!(source, Source::External);
    let limit = if is_base64 || is_html(path.as_ref()) {
        10 * MIB
    } else {
        TEXT_LIMIT
    };
    let bytes = match bounded_read::read(path, limit).await {
        Ok(bytes) => bytes,
        Err(error) => return document_error(error, limit, external).into_response(),
    };
    let mut data = serde_json::json!({ "path": display_path });
    if let Source::Project { contained } = source {
        data["contained"] = contained.into();
    }
    if is_base64 {
        data["encoding"] = "base64".into();
        data["content"] = mainframe_types::base64_data::encode(&bytes).into();
    } else {
        data["content"] = String::from_utf8_lossy(&bytes).into_owned().into();
    }
    ok(data)
}

pub(super) async fn external_file_content(
    State(ctx): State<Arc<AppCtx>>,
    Query(q): Query<HashMap<String, String>>,
) -> Response {
    let requested = match qget(&q, "path") {
        Some(p) if !p.is_empty() => p.to_string(),
        Some(_) => {
            return fail(
                StatusCode::BAD_REQUEST,
                "Too small: expected string to have >=1 characters",
            );
        }
        None => {
            return fail(
                StatusCode::BAD_REQUEST,
                "Invalid input: expected string, received undefined",
            );
        }
    };
    // `encoding` is absent, or exactly "base64".
    let encoding = qget(&q, "encoding");
    if let Some(enc) = encoding
        && enc != "base64"
    {
        return fail(
            StatusCode::BAD_REQUEST,
            "Invalid option: expected one of \"base64\"",
        );
    }
    let is_base64 = encoding == Some("base64");
    // Blocklist the raw path first so sensitive targets are rejected even when
    // the file does not exist.
    if is_blocked_external(&requested) {
        return refused().into_response();
    }
    let own = &ctx.core.own_files;
    let Ok(resolved) = tokio::fs::canonicalize(&requested).await else {
        return match own.check(&requested).await {
            Ok(()) => fail(StatusCode::NOT_FOUND, "File not found"),
            Err(err) => err.into_response(),
        };
    };
    if let Err(err) = own.check(&resolved).await {
        return err.into_response();
    }
    let resolved = resolved.to_string_lossy().into_owned();
    if is_blocked_external(&resolved) {
        return refused().into_response();
    }
    read_file(&resolved, &resolved, is_base64, Source::External).await
}

pub(crate) fn is_html(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("html") || ext.eq_ignore_ascii_case("htm"))
}

pub(crate) fn document_error(error: ReadError, limit: u64, external: bool) -> ApiError {
    match error {
        ReadError::TooLarge => ApiError::new(
            StatusCode::PAYLOAD_TOO_LARGE,
            format!("File too large (max {}MB)", limit / MIB),
        ),
        ReadError::NotRegular if external => ApiError::BadRequest("Path is not a file".into()),
        ReadError::Io(err) if err.kind() == std::io::ErrorKind::PermissionDenied => {
            ApiError::new(StatusCode::FORBIDDEN, "Access denied")
        }
        ReadError::Io(err) if external && err.kind() != std::io::ErrorKind::NotFound => {
            ApiError::Internal {
                context: "Failed to read external file".into(),
                source: mainframe_types::seam_error::SeamError::msg(err.to_string()),
                public_message: Some("Failed to read file".into()),
            }
        }
        _ => ApiError::NotFound("File not found".into()),
    }
}

const BLOCKED_PREFIXES: &[&str] = &["/etc/shadow", "/etc/master.passwd", "/etc/sudoers"];

/// Minimal sensitive-path blocklist (the user opens these explicitly, so most
/// paths are allowed): shadow/sudoers prefixes plus the private-secret patterns
/// (SSH private keys, `.aws/credentials`, `.netrc`, `.gnupg/` keyrings).
pub(crate) fn is_blocked_external(resolved: &str) -> bool {
    if BLOCKED_PREFIXES
        .iter()
        .any(|p| resolved == *p || resolved.starts_with(&format!("{p}/")))
    {
        return true;
    }
    resolved.contains("/.ssh/id_")
        || resolved.ends_with("/.aws/credentials")
        || resolved.ends_with("/.netrc")
        || resolved.contains("/.gnupg/")
}
