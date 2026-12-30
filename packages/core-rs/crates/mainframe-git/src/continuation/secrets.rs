//! Names files that look like secrets, so the member sees them before a move
//! copies them to another machine. The commits that travel are read, not the
//! working tree: a staged, committed or since deleted file goes along too.

use std::collections::{BTreeSet, HashSet};

use tokio::io::{AsyncBufReadExt as _, AsyncReadExt as _, BufReader};

use super::ContinuationResult;
use super::exec::{MoveGit, split_nul};

const EXAMPLE_ENDINGS: &[&str] = &["example", "sample", "template", "dist"];
const KEY_STORES: &[&str] = &["p12", "pfx", "jks", "keystore", "ppk"];
const SSH_KEYS: &[&str] = &["id_rsa", "id_dsa", "id_ecdsa", "id_ed25519"];
const KEY_HEADER: &[u8] = b"PRIVATE KEY-----";
const SNIFF_BYTES: u64 = 1024;
/// A deleted path and a submodule.
const NOT_A_FILE: &[&str] = &["000000", "160000"];

pub(crate) fn named_like_a_secret(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path).to_ascii_lowercase();
    let (stem, ending) = name.rsplit_once('.').unwrap_or((&name, ""));
    let environment = name == ".env" || name.starts_with(".env.") || ending == "env";
    (environment && !EXAMPLE_ENDINGS.contains(&ending))
        || SSH_KEYS.contains(&name.as_str())
        || (!stem.is_empty() && KEY_STORES.contains(&ending))
}

struct Introduced {
    blob: String,
    path: String,
}

/// Every version of a file that some commit in `base..tip` brings in, also
/// one a later commit changed or deleted. A merge adds only what it changed itself.
async fn introduced(git: &MoveGit, base: &str, tip: &str) -> ContinuationResult<Vec<Introduced>> {
    let range = format!("{base}..{tip}");
    let commits = git.run(&["rev-list", &range], None).await?;
    let raw = [
        "diff-tree",
        "--stdin",
        "--root",
        "-r",
        "-c",
        "-z",
        "--no-commit-id",
        "--no-renames",
        "--raw",
    ];
    let out = git.run(&raw, Some(commits)).await?;
    let fields = split_nul(&out);
    Ok(fields.as_chunks().0.iter().filter_map(written).collect())
}

/// Reads `:<modes> <blobs> <status>` and its path. A merge has one more mode
/// and blob per parent, and the resulting file's come last.
fn written([facts, path]: &[String; 2]) -> Option<Introduced> {
    let parents = facts.bytes().take_while(|byte| *byte == b':').count();
    let mut fields = facts[parents..].split(' ').skip(parents);
    let mode = fields.next()?;
    let blob = fields.nth(parents)?;
    (!NOT_A_FILE.contains(&mode)).then(|| Introduced {
        blob: blob.to_owned(),
        path: path.clone(),
    })
}

/// Those of `blobs` that start like a private key.
async fn private_keys(git: &MoveGit, blobs: BTreeSet<&str>) -> ContinuationResult<HashSet<String>> {
    let wanted = blobs
        .iter()
        .flat_map(|blob| [blob, "\n"])
        .collect::<String>();
    git.piped(&["cat-file", "--batch"], Some(wanted.into()), async |out| {
        let mut out = BufReader::new(out);
        let mut found = HashSet::new();
        let mut header = String::new();
        while out.read_line(&mut header).await? > 0 {
            let mut fields = header.split_whitespace();
            let blob = fields.next().unwrap_or_default().to_owned();
            let size = fields.nth(1).and_then(|size| size.parse().ok());
            let size: u64 = size
                .ok_or(std::io::ErrorKind::InvalidData)
                .map_err(std::io::Error::from)?;
            let mut start = Vec::new();
            (&mut out)
                .take(size.min(SNIFF_BYTES))
                .read_to_end(&mut start)
                .await?;
            let rest = size - start.len() as u64 + 1;
            tokio::io::copy(&mut (&mut out).take(rest), &mut tokio::io::sink()).await?;
            if start
                .windows(KEY_HEADER.len())
                .any(|part| part == KEY_HEADER)
            {
                found.insert(blob);
            }
            header.clear();
        }
        Ok(found)
    })
    .await
}

/// Every file some commit in `base..tip` brings in, also one deleted since.
pub(super) async fn travelling(
    git: &MoveGit,
    base: &str,
    tip: &str,
) -> ContinuationResult<BTreeSet<String>> {
    let files = introduced(git, base, tip).await?;
    Ok(files.into_iter().map(|file| file.path).collect())
}

/// The files in `base..tip` that look like secrets, by name or content.
pub(super) async fn find(git: &MoveGit, base: &str, tip: &str) -> ContinuationResult<Vec<String>> {
    let files = introduced(git, base, tip).await?;
    let keys = private_keys(git, files.iter().map(|file| file.blob.as_str()).collect()).await?;
    let suspect = |file: &Introduced| named_like_a_secret(&file.path) || keys.contains(&file.blob);
    let found: BTreeSet<_> = files
        .into_iter()
        .filter(suspect)
        .map(|file| file.path)
        .collect();
    Ok(found.into_iter().collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn environment_files_and_key_stores_count_but_examples_do_not() {
        for secret in [
            ".env",
            "app/.env.local",
            "prod.env",
            ".ENV.Production",
            "ssh/id_ed25519",
            "cert.p12",
        ] {
            assert!(named_like_a_secret(secret), "{secret}");
        }
        for plain in [
            ".env.example",
            "app/.env.sample",
            "environment.ts",
            "id_ed25519.pub",
            "env",
            "p12",
        ] {
            assert!(!named_like_a_secret(plain), "{plain}");
        }
    }
}
