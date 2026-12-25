use super::{GitExec, GitExecError, GitService, GitServiceError, GitTimeout};

fn scratch_error(_: std::io::Error) -> GitServiceError {
    GitExecError::Spawn("Could not prepare a temporary repository for the merge".into()).into()
}

impl<E: GitExec> GitService<E> {
    pub async fn preview_merge(&self, branch: &str) -> Result<Vec<String>, GitServiceError> {
        let head = self.rev_parse("HEAD^{commit}").await?;
        let target = self.rev_parse(&format!("{branch}^{{commit}}")).await?;
        let objects = self
            .git(argv![
                "rev-parse",
                "--path-format=absolute",
                "--git-path",
                "objects"
            ])
            .await?;
        let objects = objects.trim_end_matches('\n');
        if objects.contains(['\n', '\r']) {
            return Err(GitServiceError::UnexpectedOutput(
                "Invalid object directory".into(),
            ));
        }
        // Keep even merge drivers and new objects out of the user's checkout.
        let scratch = tempfile::tempdir().map_err(scratch_error)?;
        let cwd = scratch.path().to_string_lossy();
        let format = if head.len() == 64 { "sha256" } else { "sha1" };
        self.exec
            .exec(
                &argv![
                    "init",
                    "--bare",
                    "--template=",
                    format!("--object-format={format}")
                ],
                &cwd,
                GitTimeout::Default,
                None,
            )
            .await?;
        let alternates = scratch.path().join("objects/info/alternates");
        tokio::fs::create_dir_all(scratch.path().join("objects/info"))
            .await
            .map_err(scratch_error)?;
        tokio::fs::write(alternates, format!("{objects}\n"))
            .await
            .map_err(scratch_error)?;
        let args = argv![
            "merge-tree",
            "--write-tree",
            "--name-only",
            "--no-messages",
            "-z",
            "--stdin"
        ];
        let input = format!("{head} {target}\n").into_bytes();
        let output = self
            .exec
            .exec(&args, &cwd, GitTimeout::Default, Some(input))
            .await?;
        parse_trial(&output)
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
