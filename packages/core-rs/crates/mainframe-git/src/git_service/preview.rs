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
    pub async fn preview_merge(&self, branch: &str) -> Result<Vec<String>, GitServiceError> {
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
                &argv![
                    "init",
                    "--bare",
                    "--template=",
                    format!("--object-format={format}")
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
            "--name-only",
            "--no-messages",
            "-z",
            "--stdin"
        ]
        .to_vec();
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

fn parse_trial(output: &str) -> Result<Vec<String>, GitServiceError> {
    let invalid = || GitServiceError::UnexpectedOutput("Could not read the merge preview".into());
    let mut fields = output.strip_suffix("\0\0").ok_or_else(invalid)?.split('\0');
    let status = fields.next();
    let tree = fields.next().ok_or_else(invalid)?;
    if !matches!(tree.len(), 40 | 64) || !tree.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err(invalid());
    }
    let files: Vec<_> = fields.map(str::to_string).collect();
    match (status, files.is_empty()) {
        (Some("1"), true) | (Some("0"), false) => Ok(files),
        _ => Err(invalid()),
    }
}
