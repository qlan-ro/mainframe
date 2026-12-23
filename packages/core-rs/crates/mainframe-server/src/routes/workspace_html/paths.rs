use std::fs::File;
use std::io;
use std::path::{Component, Path, PathBuf};

use mainframe_services::workspace::ScopePath;
use serde::Serialize;

use super::Request;
use crate::bounded_read::{self, ReadError};
use crate::respond::ApiError;
use crate::routes::files::{document_error, is_blocked_external, is_html};

const LIMIT: u64 = 10 * bounded_read::MIB;

#[derive(Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Access {
    Project,
    Worktree,
    External,
}

#[derive(PartialEq, Eq)]
pub(super) struct Target {
    scope: Option<ScopePath>,
    root: Option<PathBuf>,
    pub path: PathBuf,
    pub access: Access,
    identity: (u64, u64),
    length: u64,
    modified: std::time::SystemTime,
}

pub(super) fn denied() -> ApiError {
    ApiError::new(
        axum::http::StatusCode::FORBIDDEN,
        "Access to this path is not allowed",
    )
}

fn allowed(path: &Path) -> bool {
    path.to_str().is_some_and(|s| {
        !is_blocked_external(s) && !is_blocked_external(&crate::fs_utils::path_resolve("/", s))
    })
}

fn permits_chain(requested: &Path, resolved: &Path, root: Option<&Path>, external: bool) -> bool {
    if requested == resolved {
        return true;
    }
    // A second alias can hide a blocked directory or lead back inside after an escape.
    let within = |path: &Path| root.is_some_and(|base| path.starts_with(base));
    let mut child_inside = within(resolved);
    for parent in requested.ancestors().skip(1) {
        let Ok(real) = parent.canonicalize() else {
            return false;
        };
        let inside = within(&real);
        if inside && !child_inside {
            return false;
        }
        if real == parent {
            break;
        }
        if external {
            let Ok(tail) = requested.strip_prefix(parent) else {
                return false;
            };
            if !allowed(&real.join(tail)) {
                return false;
            }
        }
        child_inside = inside;
    }
    true
}

fn classify(path: &Path, scope: Option<&ScopePath>, root: Option<&Path>) -> Access {
    let (Some(scope), Some(root)) = (scope, root) else {
        return Access::External;
    };
    if path.is_absolute() && !path.starts_with(&scope.path) && !path.starts_with(root) {
        Access::External
    } else if scope.path == scope.project_path {
        Access::Project
    } else {
        Access::Worktree
    }
}

impl Target {
    pub fn open(request: &Request, scope: Option<ScopePath>) -> Result<(Self, File), ApiError> {
        let path = Path::new(&request.path);
        let root = scope
            .as_ref()
            .map(|s| Path::new(&s.path).canonicalize())
            .transpose()
            .map_err(|_| denied())?;
        let access = classify(path, scope.as_ref(), root.as_deref());
        let external = access == Access::External;
        let requested = match &root {
            Some(base) => base.join(path),
            None => path.to_owned(),
        };
        if !requested.is_absolute() || (external && !allowed(&requested)) {
            return Err(denied());
        }
        let error = |e| document_error(e, LIMIT, external);
        let path = requested
            .canonicalize()
            .map_err(|e| error(ReadError::Io(e)))?;
        if !is_html(&path)
            || path.to_str().is_none()
            || (external && !allowed(&path))
            || !permits_chain(&requested, &path, root.as_deref(), external)
            || (!external && !root.as_ref().is_some_and(|base| path.starts_with(base)))
        {
            return Err(denied());
        }
        let file = open_canonical(&path).map_err(|e| error(ReadError::Io(e)))?;
        let metadata = bounded_read::check(&file, LIMIT).map_err(error)?;
        let identity = identity(&metadata);
        Ok((
            Self {
                scope,
                root,
                path,
                access,
                identity,
                length: metadata.len(),
                modified: metadata.modified().map_err(|e| error(ReadError::Io(e)))?,
            },
            file,
        ))
    }

    pub fn read(&self, file: File) -> Result<String, ApiError> {
        let bytes = bounded_read::read_open(file, LIMIT)
            .map_err(|err| document_error(err, LIMIT, self.access == Access::External))?;
        String::from_utf8(bytes).map_err(|_| ApiError::BadRequest("HTML must be UTF-8".into()))
    }

    fn permits(&self, path: &Path) -> bool {
        self.path
            .parent()
            .is_some_and(|base| path.starts_with(base))
            && match self.access {
                Access::External => allowed(path),
                _ => self
                    .root
                    .as_ref()
                    .is_some_and(|root| path.starts_with(root)),
            }
    }

    pub fn asset(&self, from: &Path, reference: &str) -> Option<(PathBuf, PathBuf)> {
        let base = self.path.parent()?;
        let mut path = from.parent()?.to_owned();
        let reference = reference.trim().split(['?', '#']).next()?;
        for part in reference.split('/') {
            let name = percent_encoding::percent_decode_str(part)
                .decode_utf8()
                .ok()?;
            if name.contains(['/', '\\', ':', '\0']) || name.is_empty() {
                return None;
            }
            match name.as_ref() {
                "." if part == "." => continue,
                ".." if part == ".." && path != base => {
                    path.pop();
                }
                "." | ".." => return None,
                _ => path.push(name.as_ref()),
            }
        }
        if !self.permits(&path) {
            return None;
        }
        let resolved = path.canonicalize().ok()?;
        (self.permits(&resolved)
            && permits_chain(
                &path,
                &resolved,
                Some(base),
                self.access == Access::External,
            ))
        .then_some((path, resolved))
    }
}

#[cfg(unix)]
fn identity(metadata: &std::fs::Metadata) -> (u64, u64) {
    use std::os::unix::fs::MetadataExt;
    (metadata.dev(), metadata.ino())
}

#[cfg(unix)]
pub(super) fn open_canonical(path: &Path) -> io::Result<File> {
    use rustix::fs::{Mode, OFlags, open, openat};
    #[cfg(test)]
    super::tests::before_open(path)?;
    let flags = OFlags::RDONLY | OFlags::CLOEXEC | OFlags::NOFOLLOW;
    let mut directory = open("/", flags | OFlags::DIRECTORY, Mode::empty())?;
    let mut parts = path.components().peekable();
    if parts.next() != Some(Component::RootDir) {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    while let Some(part) = parts.next() {
        let Component::Normal(name) = part else {
            return Err(io::ErrorKind::InvalidInput.into());
        };
        if parts.peek().is_none() {
            return Ok(openat(directory, name, flags | OFlags::NONBLOCK, Mode::empty())?.into());
        }
        directory = openat(directory, name, flags | OFlags::DIRECTORY, Mode::empty())?;
    }
    Err(io::ErrorKind::InvalidInput.into())
}

#[cfg(not(unix))]
fn identity(_: &std::fs::Metadata) -> (u64, u64) {
    (0, 0)
}

#[cfg(not(unix))]
pub(super) fn open_canonical(_: &Path) -> io::Result<File> {
    Err(io::ErrorKind::Unsupported.into())
}
