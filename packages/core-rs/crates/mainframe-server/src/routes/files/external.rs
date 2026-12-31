use super::*;
use crate::bounded_read::{self, MIB, ReadError, TEXT_LIMIT};
use crate::own_files::{OwnFiles, refused};
use crate::respond::ApiError;
use crate::routes::git_scope::resolve_own_folder;

pub(super) enum Source {
    Project {
        contained: bool,
    },
    /// Kept from a chat's deleted worktree.
    Kept,
    External,
}

pub(super) async fn read_file(
    path: impl AsRef<std::path::Path>,
    display_path: &str,
    is_base64: bool,
    source: Source,
) -> Response {
    let external = matches!(source, Source::External);
    let copy = path.as_ref().to_string_lossy().into_owned();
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
    match source {
        Source::Project { contained } => data["contained"] = contained.into(),
        Source::Kept => {
            data["kept"] = true.into();
            data["absolutePath"] = copy.into();
        }
        Source::External => {}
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
        ReadError::NotRegular => ApiError::BadRequest("Path is not a file".into()),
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

/// Whether a path names a file in `folder` but a `..` or a link takes it out.
fn leaves(folder: &Path, requested: &Path, resolved: &Path) -> bool {
    let Ok(real) = folder.canonicalize() else {
        return true;
    };
    (requested.starts_with(folder) || requested.starts_with(&real)) && !resolved.starts_with(&real)
}

/// The path with its links resolved, from `folder` when it is relative. A path that leads nowhere is
/// checked as given.
fn resolve(own: &OwnFiles, folder: Option<&Path>, requested: &str) -> Result<String, ApiError> {
    let requested = folder.unwrap_or(Path::new("")).join(requested);
    if is_blocked_external(&requested.to_string_lossy()) {
        return Err(refused());
    }
    let resolved = std::fs::canonicalize(&requested);
    if let (Some(folder), Ok(path)) = (folder, &resolved)
        && leaves(folder, &requested, path)
    {
        return Err(refused());
    }
    let path = resolved.as_deref().unwrap_or(&requested);
    if own.holds(path) || is_blocked_external(&path.to_string_lossy()) {
        return Err(refused());
    }
    match resolved {
        Ok(path) => Ok(path.to_string_lossy().into_owned()),
        Err(_) => Err(ApiError::NotFound("File not found".into())),
    }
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
    let folder = match qget(&q, "chatId") {
        Some(chat) => resolve_own_folder(&ctx, chat, &requested).await?,
        None => None,
    };
    let resolved = tokio::task::spawn_blocking(move || {
        let folder = folder.as_ref().map(|scope| Path::new(&scope.path));
        resolve(&ctx.core.own_files, folder, &requested)
    })
    .await
    .map_err(|err| ApiError::internal("resolve external file", err))??;
    Ok(read_file(&resolved, &resolved, is_base64, Source::External).await)
}
