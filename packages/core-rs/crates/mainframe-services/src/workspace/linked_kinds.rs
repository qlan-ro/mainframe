//! What becomes of a file a chat links to when its worktree goes.

use std::os::unix::fs::PermissionsExt as _;
use std::path::{Component, Path};

use super::ignored::is_env;

/// What builds fill. Most of it can be made again, but a report there is as good as one elsewhere.
const BUILT: &str = "target";
/// What a build makes besides executables without an ending.
const PROGRAMS: [&str; 12] = [
    "a", "class", "d", "dll", "dylib", "exe", "jar", "o", "rlib", "rmeta", "so", "wasm",
];
/// Anyone can install them again.
const PACKAGES: &str = "node_modules";

const PAGES: [&str; 3] = ["html", "htm", "md"];
const DOCUMENTS: [&str; 11] = [
    "pdf", "avif", "bmp", "gif", "heic", "ico", "jpeg", "jpg", "png", "svg", "webp",
];
/// Without these a page doesn't look or work as it did.
const PAGE_PARTS: [&str; 8] = ["css", "csv", "js", "json", "mjs", "ttf", "woff", "woff2"];

const SECRETS: [&str; 10] = [
    ".git-credentials",
    ".netrc",
    ".npmrc",
    ".pypirc",
    "credentials",
    "credentials.json",
    "secrets.json",
    "secrets.toml",
    "secrets.yaml",
    "secrets.yml",
];
const SECRET_KINDS: [&str; 7] = ["env", "jks", "key", "keystore", "p12", "pem", "pfx"];
const SECRET_STARTS: [&str; 5] = [".dev.vars", "id_dsa", "id_ecdsa", "id_ed25519", "id_rsa"];

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(super) enum Fate {
    /// The chat gets a copy.
    Stays,
    Goes,
}

/// A program or a part of one, which can be made again. Anything else in a build folder can be a
/// result that nobody can.
pub(super) fn is_built(root: &Path, path: &Path) -> bool {
    let program = match kind_of(path).as_str() {
        "" => is_executable(&root.join(path)),
        kind => PROGRAMS.contains(&kind),
    };
    program && within(path, BUILT) && !is_secret(path)
}

fn is_executable(path: &Path) -> bool {
    path.metadata()
        .is_ok_and(|found| found.permissions().mode() & 0o111 != 0)
}

fn within(path: &Path, folder: &str) -> bool {
    let mut parts = path.components();
    parts.any(|part| matches!(part, Component::Normal(name) if name == folder))
}

/// `None` for packages. `on_page` is a file a page shows, not one the chat itself links to.
pub(super) fn fate(path: &Path, on_page: bool) -> Option<Fate> {
    if within(path, PACKAGES) {
        return None;
    }
    let kind = kind_of(path);
    let shown = PAGES.contains(&kind.as_str())
        || DOCUMENTS.contains(&kind.as_str())
        || (on_page && PAGE_PARTS.contains(&kind.as_str()));
    if is_secret(path) || (within(path, BUILT) && !shown) {
        return Some(Fate::Goes);
    }
    Some(Fate::Stays)
}

pub(super) fn is_page(path: &str) -> bool {
    PAGES.contains(&kind_of(Path::new(path)).as_str())
}

fn kind_of(path: &Path) -> String {
    let kind = path.extension().unwrap_or_default();
    kind.to_string_lossy().to_ascii_lowercase()
}

fn is_secret(path: &Path) -> bool {
    let name = path.file_name().unwrap_or_default();
    let name = name.to_string_lossy().to_ascii_lowercase();
    is_env(&name)
        || SECRETS.contains(&name.as_str())
        || SECRET_KINDS.contains(&kind_of(path).as_str())
        || SECRET_STARTS.iter().any(|start| name.starts_with(start))
}
