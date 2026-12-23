use std::collections::BTreeMap;

use mainframe_db::artifact_drafts::DraftFile;
use mainframe_db::artifact_previews::Grant;
use mainframe_types::base64_data;
use serde::Serialize;
use serde_json::value::RawValue;

use super::policy;
use crate::respond::ApiError;
use crate::routes::preview_guard;

const HOST: &str = include_str!("host.html");
const SLOT: &str = "\"__PREVIEW__\"";

/// One HTML page of a bundle, and the files it may refer to.
pub(super) struct Page {
    path: String,
    html: String,
    others: Vec<DraftFile>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Embedded<'a> {
    path: &'a str,
    html: &'a str,
    /// Bundle path to `data:` URL.
    files: BTreeMap<&'a str, String>,
    sandbox: &'a str,
    network: bool,
    /// Null when this version may not save data.
    saved: Option<&'a RawValue>,
}

fn extension(path: &str) -> String {
    let name = path.rsplit('/').next().unwrap_or(path);
    name.rsplit_once('.')
        .map(|(_, extension)| extension.to_ascii_lowercase())
        .unwrap_or_default()
}

fn mime(path: &str) -> &'static str {
    match extension(path).as_str() {
        "js" | "mjs" => "text/javascript",
        "css" => "text/css",
        "json" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "ico" => "image/x-icon",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "mp3" => "audio/mpeg",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        _ => "application/octet-stream",
    }
}

impl Page {
    pub fn new(path: String, mut files: Vec<DraftFile>) -> Result<Self, ApiError> {
        if !matches!(extension(&path).as_str(), "html" | "htm") {
            return Err(ApiError::BadRequest("Only an HTML page can run".into()));
        }
        let index = files
            .iter()
            .position(|file| file.path == path)
            .ok_or_else(|| ApiError::NotFound("File not found".into()))?;
        let html = String::from_utf8(files.swap_remove(index).content)
            .map_err(|_| ApiError::BadRequest("The page is not UTF-8 text".into()))?;
        Ok(Self {
            path,
            html,
            others: files,
        })
    }

    pub fn bytes(&self) -> usize {
        let others = self.others.iter().map(|file| file.content.len());
        self.html.len() + others.sum::<usize>()
    }

    pub fn document(&self, grant: &Grant) -> Result<String, ApiError> {
        let broken = |error| ApiError::internal("encode preview", error);
        let files = self.others.iter().map(|file| {
            let data = base64_data::encode(&file.content);
            let url = format!("data:{};base64,{data}", mime(&file.path));
            (file.path.as_str(), url)
        });
        let saved = grant
            .permissions
            .saved_data
            .then(|| serde_json::from_str(grant.data.as_deref().unwrap_or("{}")))
            .transpose()
            .map_err(broken)?;
        let embedded = serde_json::to_string(&Embedded {
            path: &self.path,
            html: &self.html,
            files: files.collect(),
            sandbox: policy::sandbox(grant.permissions),
            network: grant.permissions.network,
            saved,
        })
        .map_err(broken)?;
        // The page's own `</script>` must not end the script that carries it.
        Ok(preview_guard::host(HOST).replacen(SLOT, &embedded.replace('<', "\\u003c"), 1))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use mainframe_db::artifact_previews::Permissions;

    fn page(html: &str) -> Page {
        let file = |path: &str, content: &[u8]| DraftFile {
            path: path.into(),
            content: content.to_vec(),
        };
        let files = vec![file("index.html", html.as_bytes()), file("a.js", b"1")];
        Page::new("index.html".into(), files).ok().unwrap()
    }

    #[test]
    fn the_page_cannot_close_the_script_that_carries_it() {
        let document = page("<script>x</script><!--").document(&Grant::default());
        let document = document.unwrap();
        assert!(!document.contains("x</script>"));
        assert!(document.contains(r"\u003c/script>\u003c!--"));
        assert!(document.contains("data:text/javascript;base64,MQ=="));
        assert!(!document.contains(SLOT));
    }

    #[test]
    fn saved_data_is_embedded_only_with_its_permission() {
        let grant = |saved_data| Grant {
            permissions: Permissions {
                saved_data,
                ..Permissions::default()
            },
            data: Some(r#"{"score":"</script>7"}"#.into()),
        };
        let allowed = page("").document(&grant(true)).unwrap();
        assert!(allowed.contains(r#""saved":{"score":"\u003c/script>7"}"#));
        let denied = page("").document(&grant(false)).unwrap();
        assert!(denied.contains(r#""saved":null"#));
        assert!(!denied.contains("score"));
    }
}
