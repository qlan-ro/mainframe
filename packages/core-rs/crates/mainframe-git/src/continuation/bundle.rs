//! Reads a bundle header without Git, so a destination can check an
//! incoming bundle's prerequisites and refs before Git touches it.

use std::path::Path;

use tokio::io::AsyncReadExt;

use super::{ContinuationError, ContinuationResult};

const MAX_HEADER: u64 = 64 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub(super) struct BundleHeader {
    pub prerequisites: Vec<String>,
    pub refs: Vec<(String, String)>,
}

fn invalid(reason: &str) -> ContinuationError {
    ContinuationError::InvalidPayload(format!("bundle header: {reason}"))
}

pub(super) async fn read_header(bundle: &Path) -> ContinuationResult<BundleHeader> {
    let mut start = Vec::new();
    tokio::fs::File::open(bundle)
        .await?
        .take(MAX_HEADER)
        .read_to_end(&mut start)
        .await?;
    parse_header(&start)
}

fn parse_header(window: &[u8]) -> ContinuationResult<BundleHeader> {
    let end = window
        .windows(2)
        .position(|pair| pair == b"\n\n")
        .ok_or_else(|| invalid("unterminated"))?;
    let text = std::str::from_utf8(&window[..end]).map_err(|_| invalid("not UTF-8"))?;
    let mut lines = text.lines();
    match lines.next() {
        Some("# v2 git bundle" | "# v3 git bundle") => {}
        _ => return Err(invalid("unknown version")),
    }
    let mut header = BundleHeader::default();
    for line in lines {
        if line.starts_with('@') {
            continue;
        }
        if let Some(prerequisite) = line.strip_prefix('-') {
            let sha = prerequisite.split(' ').next().unwrap_or_default();
            header.prerequisites.push(sha.to_string());
            continue;
        }
        let (sha, name) = line
            .split_once(' ')
            .ok_or_else(|| invalid("bad ref line"))?;
        header.refs.push((sha.to_string(), name.to_string()));
    }
    Ok(header)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_prerequisites_and_refs() {
        let bundle = b"# v3 git bundle\n@object-format=sha1\n-aaa base commit\nbbb refs/x\n\nPACK";
        let header = parse_header(bundle).unwrap();
        assert_eq!(header.prerequisites, vec!["aaa"]);
        assert_eq!(header.refs, vec![("bbb".to_string(), "refs/x".to_string())]);
    }

    #[test]
    fn rejects_unknown_versions_and_unterminated_headers() {
        assert!(parse_header(b"# v9 git bundle\n\n").is_err());
        assert!(parse_header(b"# v2 git bundle\nbbb refs/x\n").is_err());
    }
}
