use std::path::Path;

/// Says which files the `files.*` actions leave alone.
pub trait FileGuard: Send + Sync {
    /// `path` is absolute, with its links resolved. May block.
    fn refuses(&self, path: &Path) -> bool;
}
