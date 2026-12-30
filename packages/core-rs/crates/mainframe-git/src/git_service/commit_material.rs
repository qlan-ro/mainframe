//! What a commit message is written from: the changes, and how the last commits sound.

use super::{END_OF_OPTIONS, GitExec, GitService, GitServiceError, LITERAL_PATHSPECS};
use crate::continuation::named_like_a_secret;
use crate::git_parse::parse_status_lines;

const STYLE_COMMITS: &str = "-8";
/// Lines of patch, in all and of one file. A longer change is only counted.
const PATCH_LINES: usize = 1_200;
const FILE_LINES: usize = 400;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CommitMaterial {
    /// The last messages, newest first.
    pub messages: Vec<String>,
    /// `M src/a.ts`, every changed file.
    pub files: Vec<String>,
    /// The smaller changes in full, without files named like a secret.
    pub patch: String,
}

impl<E: GitExec> GitService<E> {
    pub async fn commit_material(&self) -> Result<CommitMaterial, GitServiceError> {
        let status = self.status_raw().await?;
        let files = parse_status_lines(&status)
            .into_iter()
            .map(|entry| format!("{} {}", entry.status, entry.path))
            .collect();
        // Before the first commit there is no HEAD to compare with or to imitate.
        if self
            .git(argv!["rev-parse", "--verify", "--quiet", "HEAD"])
            .await
            .is_err()
        {
            return Ok(CommitMaterial {
                files,
                ..CommitMaterial::default()
            });
        }
        let log = self
            .git(argv![
                "log",
                STYLE_COMMITS,
                "--no-merges",
                "--format=%B%x00"
            ])
            .await?;
        let messages = log.split('\0').map(str::trim);
        let messages = messages.filter(|message| !message.is_empty());
        Ok(CommitMaterial {
            messages: messages.map(str::to_owned).collect(),
            files,
            patch: self.short_patch().await?,
        })
    }

    async fn short_patch(&self) -> Result<String, GitServiceError> {
        let counts = self
            .git(argv![
                "diff",
                "--no-ext-diff",
                "--no-renames",
                "--numstat",
                "-z",
                "HEAD"
            ])
            .await?;
        let mut left = PATCH_LINES;
        let paths: Vec<String> = counts
            .split('\0')
            .filter_map(|line| {
                let mut fields = line.splitn(3, '\t');
                let added: usize = fields.next()?.parse().ok()?;
                let removed: usize = fields.next()?.parse().ok()?;
                let path = fields.next()?;
                let lines = added + removed;
                if lines > FILE_LINES || lines > left || named_like_a_secret(path) {
                    return None;
                }
                left -= lines;
                Some(path.to_owned())
            })
            .collect();
        if paths.is_empty() {
            return Ok(String::new());
        }
        // The paths are relative to the repository, not to the project's folder in it.
        let root = self.git(argv!["rev-parse", "--show-toplevel"]).await?;
        let mut args = argv![
            "-C",
            root.trim_end_matches('\n'),
            LITERAL_PATHSPECS,
            "diff",
            "--no-ext-diff",
            "--no-textconv",
            "--no-color",
            "--no-renames",
            "-U1",
            END_OF_OPTIONS,
            "HEAD",
            "--"
        ];
        args.extend(paths);
        Ok(self.git(args).await?)
    }
}

#[cfg(test)]
#[path = "commit_material_tests.rs"]
mod tests;
