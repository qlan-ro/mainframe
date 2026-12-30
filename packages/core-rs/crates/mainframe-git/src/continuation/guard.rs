//! Content rules both sides enforce: no new symlinks or submodules, and no
//! path whose attributes would run a filter program on clean or checkout.

use super::exec::{MoveGit, split_nul};
use super::{ContinuationError, ContinuationResult, UnsupportedKind};

const SYMLINK: &str = "120000";
const GITLINK: &str = "160000";

/// Refuses any symlink or submodule that `tree` adds or changes relative to `base`.
pub(super) async fn reject_special_entries(
    git: &MoveGit,
    base: &str,
    tree: &str,
) -> ContinuationResult<()> {
    let out = git
        .run(&["diff-tree", "-r", "-z", "--no-renames", base, tree], None)
        .await?;
    let fields = split_nul(&out);
    for pair in fields.chunks(2) {
        let [meta, path] = pair else { continue };
        let mut parts = meta.trim_start_matches(':').split(' ');
        let new_mode = parts.nth(1).unwrap_or_default();
        let kind = match new_mode {
            SYMLINK => UnsupportedKind::Symlink,
            GITLINK => UnsupportedKind::Submodule,
            _ => continue,
        };
        return Err(ContinuationError::UnsupportedEntry {
            path: path.clone(),
            kind,
        });
    }
    Ok(())
}

/// Where Git reads `.gitattributes` from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Attributes {
    WorkingTree,
    Index,
}

/// Refuses when any of `paths` has a `filter` attribute.
pub(super) async fn reject_filtered_paths(
    git: &MoveGit,
    paths: &[String],
    attributes: Attributes,
) -> ContinuationResult<()> {
    if paths.is_empty() {
        return Ok(());
    }
    let mut args = vec!["check-attr", "-z", "--stdin"];
    if attributes == Attributes::Index {
        args.push("--cached");
    }
    args.push("filter");
    let stdin = paths.iter().flat_map(|p| p.bytes().chain([0])).collect();
    let out = git.run(&args, Some(stdin)).await?;
    for triple in split_nul(&out).chunks(3) {
        let [path, _, value] = triple else { continue };
        if value != "unspecified" && value != "unset" {
            return Err(ContinuationError::UnsupportedEntry {
                path: path.clone(),
                kind: UnsupportedKind::Filtered,
            });
        }
    }
    Ok(())
}
