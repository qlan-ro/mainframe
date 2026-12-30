//! A move that nobody staged: git lists it as a deleted file and a new one.

use std::collections::{HashMap, HashSet};
use std::hash::Hash;
use std::path::Path;

use super::tree_state::{ListedFile, WorkingTree};
use super::{GitExec, GitExecError, GitService};

/// A file by its place in the list, with the content git knows or would give it.
struct Side {
    index: usize,
    oid: String,
}

impl<E: GitExec> GitService<E> {
    /// Gives a new file the `old_path` of the deleted one with the same
    /// content. The deleted file stays listed. Files that git can't read keep
    /// both entries as they are.
    pub async fn name_moves(&self, tree: &mut WorkingTree) {
        match self.moves(tree).await {
            Ok(moves) => {
                for (new, old) in moves {
                    tree.files[new].entry.old_path = Some(tree.files[old].entry.path.clone());
                }
            }
            Err(error) => tracing::warn!(%error, "could not look for moved files"),
        }
    }

    async fn moves(&self, tree: &WorkingTree) -> Result<Vec<(usize, usize)>, GitExecError> {
        let gone = with_status(&tree.files, "D");
        let new = with_status(&tree.files, "??");
        if gone.is_empty() || new.is_empty() {
            return Ok(Vec::new());
        }
        let known = self.staged_content(&tree.files, &gone).await?;
        let sizes: HashSet<u64> = known.iter().map(|(_, size)| *size).collect();
        let root = Path::new(&tree.root);
        let mut same_size = Vec::new();
        for index in new {
            let path = root.join(&tree.files[index].entry.path);
            // expected: a file can vanish after it was listed
            let Ok(meta) = tokio::fs::symlink_metadata(&path).await else {
                continue;
            };
            if meta.is_file() && sizes.contains(&meta.len()) {
                same_size.push((index, path.to_string_lossy().into_owned()));
            }
        }
        if same_size.is_empty() {
            return Ok(Vec::new());
        }
        let paths: String = same_size.iter().map(|(_, p)| format!("{p}\n")).collect();
        let hashed = self
            .git_with_input(argv!["hash-object", "--stdin-paths"], paths.into_bytes())
            .await?;
        let new = same_size.iter().zip(hashed.lines());
        let new = new.map(|((index, _), oid)| Side {
            index: *index,
            oid: oid.to_owned(),
        });
        let gone = known.into_iter().map(|(side, _)| side).collect();
        Ok(pairs(&tree.files, gone, new.collect()))
    }

    /// The content and size the index has for each file. An empty one says
    /// nothing about where it went.
    async fn staged_content(
        &self,
        files: &[ListedFile],
        gone: &[usize],
    ) -> Result<Vec<(Side, u64)>, GitExecError> {
        let names: String = gone
            .iter()
            .map(|index| format!(":{}\n", files[*index].entry.path))
            .collect();
        let check = argv!["cat-file", "--batch-check=%(objectname) %(objectsize)"];
        let sizes = self.git_with_input(check, names.into_bytes()).await?;
        let read = |(index, line): (&usize, &str)| {
            let (oid, size) = line.split_once(' ')?;
            let size = size.parse().ok().filter(|size| *size > 0)?;
            let (index, oid) = (*index, oid.to_owned());
            Some((Side { index, oid }, size))
        };
        Ok(gone.iter().zip(sizes.lines()).filter_map(read).collect())
    }
}

/// `git`'s line protocols can't name a path with a line break in it.
fn with_status(files: &[ListedFile], status: &str) -> Vec<usize> {
    let listed = files.iter().enumerate();
    listed
        .filter(|(_, file)| file.entry.status == status && !file.entry.path.contains('\n'))
        .map(|(index, _)| index)
        .collect()
}

/// Pairs what can only be one move. Among several files with the same content
/// the name decides, and without that nobody can say which of them moved.
fn pairs(files: &[ListedFile], gone: Vec<Side>, new: Vec<Side>) -> Vec<(usize, usize)> {
    let name = |side: &Side| Path::new(&files[side.index].entry.path).file_name();
    let mut moves = one_to_one(&gone, &new, |side| (side.oid.as_str(), name(side)));
    let paired: HashSet<usize> = moves.iter().flat_map(|(new, old)| [*new, *old]).collect();
    let left = |side: &&Side| !paired.contains(&side.index);
    let (gone, new) = (gone.iter().filter(left), new.iter().filter(left));
    moves.extend(one_to_one(gone, new, |side| side.oid.as_str()));
    moves
}

/// The new and the old file of each `key` that exactly one of either has.
fn one_to_one<'a, K: Eq + Hash>(
    gone: impl IntoIterator<Item = &'a Side>,
    new: impl IntoIterator<Item = &'a Side>,
    key: impl Fn(&'a Side) -> K,
) -> Vec<(usize, usize)> {
    let mut groups: HashMap<K, [Vec<usize>; 2]> = HashMap::new();
    for side in gone {
        groups.entry(key(side)).or_default()[0].push(side.index);
    }
    for side in new {
        groups.entry(key(side)).or_default()[1].push(side.index);
    }
    let found = groups.into_values().filter_map(|[old, new]| {
        let ([old], [new]) = (old.as_slice(), new.as_slice()) else {
            return None;
        };
        Some((*new, *old))
    });
    found.collect()
}

#[cfg(test)]
#[path = "moves_tests.rs"]
mod tests;
