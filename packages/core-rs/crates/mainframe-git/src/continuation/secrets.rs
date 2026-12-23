//! Names new files that look like secrets, so the member sees them before a
//! move copies them to another machine.

use std::path::Path;

use tokio::io::AsyncReadExt;

const EXAMPLE_ENDINGS: &[&str] = &["example", "sample", "template", "dist"];
const KEY_STORES: &[&str] = &["p12", "pfx", "jks", "keystore", "ppk"];
const SSH_KEYS: &[&str] = &["id_rsa", "id_dsa", "id_ecdsa", "id_ed25519"];
const KEY_HEADER: &[u8] = b"PRIVATE KEY-----";
const SNIFF_BYTES: u64 = 1024;

fn named_like_a_secret(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path).to_ascii_lowercase();
    let (stem, ending) = name.rsplit_once('.').unwrap_or((&name, ""));
    let environment = name == ".env" || name.starts_with(".env.") || ending == "env";
    (environment && !EXAMPLE_ENDINGS.contains(&ending))
        || SSH_KEYS.contains(&name.as_str())
        || (!stem.is_empty() && KEY_STORES.contains(&ending))
}

async fn holds_a_private_key(file: &Path) -> std::io::Result<bool> {
    let mut start = Vec::new();
    tokio::fs::File::open(file)
        .await?
        .take(SNIFF_BYTES)
        .read_to_end(&mut start)
        .await?;
    Ok(start
        .windows(KEY_HEADER.len())
        .any(|part| part == KEY_HEADER))
}

/// Those of `paths`, relative to `root`, that look like secrets.
pub(super) async fn find(root: &Path, paths: &[&str]) -> std::io::Result<Vec<String>> {
    let mut found = Vec::new();
    for path in paths {
        if named_like_a_secret(path) || holds_a_private_key(&root.join(path)).await? {
            found.push((*path).to_owned());
        }
    }
    Ok(found)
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
