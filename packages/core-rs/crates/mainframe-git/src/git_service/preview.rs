use mainframe_types::git::ConflictFile;

use super::{GitExec, GitExecError, GitService, GitServiceError, GitTimeout};

fn scratch_error(_: std::io::Error) -> GitServiceError {
    GitExecError::Spawn("Could not prepare a temporary repository for the merge".into()).into()
}

/// Copies one of the repository's own files that decides how a merge goes.
async fn copy_setting(from: &str, to: std::path::PathBuf) -> Result<(), GitServiceError> {
    match tokio::fs::copy(from, to).await {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(scratch_error(error)),
        _ => Ok(()),
    }
}

impl<E: GitExec> GitService<E> {
    /// The files a merge of `branch` would leave in conflict.
    pub async fn preview_merge(&self, branch: &str) -> Result<Vec<ConflictFile>, GitServiceError> {
        let head = self.rev_parse("HEAD^{commit}").await?;
        let target = self.rev_parse(&format!("{branch}^{{commit}}")).await?;
        let scratch = self.scratch_repository(&head).await?;
        let cwd = scratch.path().to_string_lossy();
        let output = match self.trial(&head, &target, &cwd, true).await {
            Err(error) if error.to_string().contains("unknown option") => {
                self.trial(&head, &target, &cwd, false).await?
            }
            output => output?,
        };
        parse_trial(&output)
    }

    /// Keeps even merge drivers and new objects out of the user's checkout.
    async fn scratch_repository(&self, head: &str) -> Result<tempfile::TempDir, GitServiceError> {
        let paths = self
            .git(argv![
                "rev-parse",
                "--path-format=absolute",
                "--git-path",
                "objects",
                "--git-path",
                "shallow",
                "--git-path",
                "info/attributes"
            ])
            .await?;
        let paths: Vec<_> = paths.trim_end_matches('\n').split('\n').collect();
        let [objects, shallow, attributes] = paths[..] else {
            return Err(GitServiceError::UnexpectedOutput(
                "Invalid object directory".into(),
            ));
        };
        let scratch = tempfile::tempdir().map_err(scratch_error)?;
        let format = if head.len() == 64 { "sha256" } else { "sha1" };
        self.exec
            .exec(
                &[
                    "init".into(),
                    "--bare".into(),
                    "--template=".into(),
                    format!("--object-format={format}"),
                ],
                &scratch.path().to_string_lossy(),
                GitTimeout::Default,
                None,
            )
            .await?;
        for folder in ["objects/info", "info"] {
            tokio::fs::create_dir_all(scratch.path().join(folder))
                .await
                .map_err(scratch_error)?;
        }
        let alternates = scratch.path().join("objects/info/alternates");
        tokio::fs::write(alternates, format!("{objects}\n"))
            .await
            .map_err(scratch_error)?;
        copy_setting(shallow, scratch.path().join("shallow")).await?;
        copy_setting(attributes, scratch.path().join("info/attributes")).await?;
        Ok(scratch)
    }

    /// `attributes`: read `.gitattributes` from `head`, which Git can since 2.41.
    async fn trial(
        &self,
        head: &str,
        target: &str,
        cwd: &str,
        attributes: bool,
    ) -> Result<String, GitServiceError> {
        let mut args = argv![
            "merge-tree",
            "--write-tree",
            "--no-messages",
            "-z",
            "--stdin"
        ];
        if attributes {
            args.insert(0, format!("--attr-source={head}"));
        }
        let input = format!("{head} {target}\n").into_bytes();
        Ok(self
            .exec
            .exec(&args, cwd, GitTimeout::Default, Some(input))
            .await?)
    }
}

fn unreadable() -> GitServiceError {
    GitServiceError::UnexpectedOutput("Could not read the merge preview".into())
}

fn parse_trial(output: &str) -> Result<Vec<ConflictFile>, GitServiceError> {
    let mut fields = output
        .strip_suffix("\0\0")
        .ok_or_else(unreadable)?
        .split('\0');
    let status = fields.next();
    let tree = fields.next().ok_or_else(unreadable)?;
    if !matches!(tree.len(), 40 | 64) || !tree.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err(unreadable());
    }
    let files = conflict_files(fields)?;
    match (status, files.is_empty()) {
        (Some("1"), true) | (Some("0"), false) => Ok(files),
        _ => Err(unreadable()),
    }
}

/// Git lists one `<mode> <object> <stage>\t<path>` for each side that has the file.
fn conflict_files<'a>(
    entries: impl Iterator<Item = &'a str>,
) -> Result<Vec<ConflictFile>, GitServiceError> {
    let mut files: Vec<(String, u8)> = Vec::new();
    for entry in entries {
        let (info, path) = entry.split_once('\t').ok_or_else(unreadable)?;
        let side = match info.rsplit(' ').next() {
            Some("1") => 0b001,
            Some("2") => 0b010,
            Some("3") => 0b100,
            _ => return Err(unreadable()),
        };
        match files.last_mut().filter(|(last, _)| last == path) {
            Some((_, sides)) => *sides |= side,
            None => files.push((path.into(), side)),
        }
    }
    Ok(files
        .into_iter()
        .map(|(path, sides)| ConflictFile {
            path,
            status: conflict_status(sides).into(),
        })
        .collect())
}

/// Base, ours and theirs from the lowest bit up, as `git status` names them.
fn conflict_status(sides: u8) -> &'static str {
    match sides {
        0b001 => "DD",
        0b010 => "AU",
        0b100 => "UA",
        0b011 => "UD",
        0b101 => "DU",
        0b110 => "AA",
        _ => "UU",
    }
}
