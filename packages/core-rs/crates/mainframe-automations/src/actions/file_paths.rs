//! Where the path of a `files.*` step really leads.

use std::io::{Error, ErrorKind, Result};
use std::path::{Component, Path, PathBuf};

use super::{ActionCtx, expand_user_path};

/// As many links as macOS and Linux follow in one path, at least.
const MAX_LINKS: u8 = 40;

/// The file `raw` names, without a link in its path, unless `ctx.files` refuses it.
/// Open this path, not `raw`.
pub(super) async fn target(raw: &str, ctx: &ActionCtx) -> Result<PathBuf> {
    let path = expand_user_path(raw, ctx.project_root.as_deref()).ok_or_else(|| {
        let reason = "this automation has no project, so the path must start with / or ~/";
        Error::new(ErrorKind::InvalidInput, reason)
    })?;
    let guard = ctx.files.clone();
    let resolve = move || {
        let target = resolved(&path, MAX_LINKS)?;
        if guard.refuses(&target) {
            let reason = "automations cannot use Mainframe's own folders";
            return Err(Error::new(ErrorKind::PermissionDenied, reason));
        }
        Ok(target)
    };
    tokio::task::spawn_blocking(resolve)
        .await
        .map_err(Error::other)?
}

/// Like `canonicalize`, also for a file that a write would still have to create.
fn resolved(path: &Path, links: u8) -> Result<PathBuf> {
    match path.canonicalize() {
        Err(err) if err.kind() == ErrorKind::NotFound => {}
        found => return found,
    }
    let (Some(parent), Some(last)) = (path.parent(), path.components().next_back()) else {
        return Err(ErrorKind::NotFound.into());
    };
    // A link to a file that does not exist yet: a write creates its target.
    if let Ok(to) = path.read_link() {
        return resolved_again(&parent.join(to), links);
    }
    // It is there and yet has no path of its own, like `/.vol/<device>/<inode>` on a Mac.
    if path.symlink_metadata().is_ok() {
        return Err(ErrorKind::PermissionDenied.into());
    }
    let mut folder = resolved(parent, links)?;
    match last {
        Component::ParentDir => {
            folder.pop();
        }
        last => folder.push(last),
    }
    // `missing/../link` and `link/` could not be read as a link, but the plain spelling can.
    if folder.as_os_str() != path.as_os_str() {
        return resolved_again(&folder, links);
    }
    Ok(folder)
}

fn resolved_again(path: &Path, links: u8) -> Result<PathBuf> {
    let left = links.checked_sub(1);
    resolved(path, left.ok_or_else(|| Error::other("too many links"))?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::symlink;

    #[test]
    fn a_path_resolves_before_its_file_exists() {
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().canonicalize().unwrap();
        fs::create_dir_all(home.join("data")).unwrap();
        symlink("data", home.join("alias")).unwrap();
        symlink("alias/new.json", home.join("dangling")).unwrap();
        symlink("loop", home.join("loop")).unwrap();
        for (raw, expected) in [
            ("data/new.json", "data/new.json"),
            ("alias/new.json", "data/new.json"),
            ("alias/a/b/new.json", "data/a/b/new.json"),
            ("missing/../data/new.json", "data/new.json"),
            ("dangling", "data/new.json"),
            ("missing/../dangling", "data/new.json"),
            ("dangling/", "data/new.json"),
            ("dangling/.", "data/new.json"),
            ("missing/../alias/new.json", "data/new.json"),
            ("missing/a/../../alias/b/../new.json", "data/new.json"),
        ] {
            let found = resolved(&home.join(raw), MAX_LINKS).unwrap();
            assert_eq!(found, home.join(expected), "{raw}");
        }
        for endless in ["loop", "missing/../loop"] {
            assert!(resolved(&home.join(endless), MAX_LINKS).is_err());
        }
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn a_path_made_of_file_numbers_is_refused() {
        use std::os::unix::fs::MetadataExt;
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("a.json"), "{}").unwrap();
        for (name, more) in [("a.json", ""), ("", "/new.json")] {
            let found = fs::metadata(dir.path().join(name)).unwrap();
            let raw = format!("/.vol/{}/{}{more}", found.dev(), found.ino());
            let refused = resolved(Path::new(&raw), MAX_LINKS).unwrap_err();
            assert_eq!(refused.kind(), ErrorKind::PermissionDenied, "{raw}");
        }
    }
}
