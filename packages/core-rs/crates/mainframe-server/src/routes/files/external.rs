use super::*;
use crate::bounded_read::{self, MIB, ReadError, TEXT_LIMIT};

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
    let is_html = path
        .as_ref()
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("html") || ext.eq_ignore_ascii_case("htm"));
    let limit = if is_base64 || is_html {
        10 * MIB
    } else {
        TEXT_LIMIT
    };
    let bytes = match bounded_read::read(path, limit).await {
        Ok(bytes) => bytes,
        Err(err) => return read_error(err, limit, external),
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

fn read_error(err: ReadError, limit: u64, external: bool) -> Response {
    match err {
        ReadError::TooLarge => fail(
            StatusCode::PAYLOAD_TOO_LARGE,
            format!("File too large (max {}MB)", limit / MIB),
        ),
        ReadError::NotRegular if external => fail(StatusCode::BAD_REQUEST, "Path is not a file"),
        ReadError::Io(err) if err.kind() == std::io::ErrorKind::PermissionDenied => {
            fail(StatusCode::FORBIDDEN, "Access denied")
        }
        ReadError::Io(err) if external && err.kind() != std::io::ErrorKind::NotFound => {
            crate::respond::fail_internal(
                "Failed to read external file",
                &err,
                "Failed to read file",
            )
        }
        _ => fail(StatusCode::NOT_FOUND, "File not found"),
    }
}
