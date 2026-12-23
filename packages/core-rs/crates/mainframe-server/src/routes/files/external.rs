#[cfg(unix)]
use std::os::unix::fs::MetadataExt;

use super::*;
use crate::bounded_read::{self, MIB, ReadError, TEXT_LIMIT};
use crate::ctx::CoreCtx;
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

/// The parts of the data folder that hold a chat's own files: the working folders of
/// chats without a project, attachments and the images Codex made.
const CHAT_FILES: [&str; 3] = ["scratch", "attachments", "codex-home/generated_images"];

/// True for a path in the daemon's own data and settings folders.
/// The files of chats in there open like any other.
pub(crate) fn in_data_folder(core: &CoreCtx, path: &Path) -> bool {
    let inside = |folder: &Path| is_inside(folder, path);
    (inside(&core.data_dir) || inside(&core.config_dir))
        && !CHAT_FILES
            .iter()
            .any(|name| inside(&core.data_dir.join(name)))
}

/// Compares the folders themselves, not their names.
fn is_inside(folder: &Path, path: &Path) -> bool {
    let folder = identity(folder);
    folder.is_some() && path.ancestors().any(|parent| identity(parent) == folder)
}

#[cfg(unix)]
fn identity(path: &Path) -> Option<(u64, u64)> {
    let metadata = std::fs::metadata(path).ok()?;
    Some((metadata.dev(), metadata.ino()))
}

#[cfg(not(unix))]
fn identity(path: &Path) -> Option<std::path::PathBuf> {
    path.canonicalize().ok()
}

fn refused() -> ApiError {
    ApiError::new(StatusCode::FORBIDDEN, "Access to this path is not allowed")
}

/// Checks the path as given and again with its links resolved.
fn resolve(core: &CoreCtx, requested: &str) -> Result<String, ApiError> {
    let allowed = |path: &str| !is_blocked_external(path) && !in_data_folder(core, Path::new(path));
    if !allowed(requested) {
        return Err(refused());
    }
    let resolved = std::fs::canonicalize(requested)
        .map_err(|_| ApiError::NotFound("File not found".into()))?;
    let resolved = resolved.to_string_lossy().into_owned();
    if !allowed(&resolved) {
        return Err(refused());
    }
    Ok(resolved)
}

/// `GET /api/files/external`
pub(super) async fn content(
    State(ctx): State<Arc<AppCtx>>,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Response, ApiError> {
    let invalid = |message: &str| Err(ApiError::BadRequest(message.into()));
    let requested = match qget(&q, "path") {
        Some("") => return invalid("Too small: expected string to have >=1 characters"),
        Some(path) => path.to_string(),
        None => return invalid("Invalid input: expected string, received undefined"),
    };
    let encoding = qget(&q, "encoding");
    if encoding.is_some_and(|encoding| encoding != "base64") {
        return invalid("Invalid option: expected one of \"base64\"");
    }
    let is_base64 = encoding.is_some();
    let resolved = tokio::task::spawn_blocking(move || resolve(&ctx.core, &requested))
        .await
        .map_err(|err| ApiError::internal("resolve external file", err))??;
    Ok(read_file(&resolved, &resolved, is_base64, Source::External).await)
}
