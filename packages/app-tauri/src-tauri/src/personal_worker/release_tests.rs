use super::*;

const ARCHIVE: &[u8] = b"official tarball bytes";

fn metadata(tag: &str, asset: serde_json::Value) -> Vec<u8> {
    serde_json::json!({ "tag_name": tag, "draft": false, "assets": [asset] })
        .to_string()
        .into_bytes()
}

fn asset(name: &str, digest: Option<String>, url: Option<&str>) -> serde_json::Value {
    let default_url = format!("https://github.com/{REPO}/releases/download/v2.4.0/{name}");
    serde_json::json!({
        "name": name,
        "size": ARCHIVE.len(),
        "browser_download_url": url.map(str::to_string).unwrap_or(default_url),
        "digest": digest,
    })
}

fn good_digest() -> Option<String> {
    Some(format!("sha256:{}", sha256_hex(ARCHIVE)))
}

#[test]
fn pins_the_matching_asset_and_accepts_only_identical_bytes() {
    let json = metadata(
        "v2.4.0",
        asset(Arch::Arm64.asset_name(), good_digest(), None),
    );
    let pinned = pin_asset(&json, "2.4.0", Arch::Arm64).unwrap();
    assert_eq!(verify_archive(&pinned, ARCHIVE), Ok(()));
    assert_eq!(
        verify_archive(&pinned, b"official tarball byteZ"),
        Err(WorkerError::DigestMismatch)
    );
    assert_eq!(
        verify_archive(&pinned, b"short"),
        Err(WorkerError::DigestMismatch)
    );
}

#[test]
fn release_metadata_without_a_trustworthy_digest_fails_closed() {
    let name = Arch::X64.asset_name();
    let other_url = format!("https://example.com/{name}");
    for (case, json) in [
        ("no digest", metadata("v2.4.0", asset(name, None, None))),
        (
            "sha1 digest",
            metadata(
                "v2.4.0",
                asset(name, Some(format!("sha1:{}", "a".repeat(40))), None),
            ),
        ),
        (
            "short digest",
            metadata("v2.4.0", asset(name, Some("sha256:abc".into()), None)),
        ),
        (
            "uppercase digest",
            metadata(
                "v2.4.0",
                asset(name, Some(format!("sha256:{}", "A".repeat(64))), None),
            ),
        ),
        (
            "foreign url",
            metadata("v2.4.0", asset(name, good_digest(), Some(&other_url))),
        ),
        ("not json", b"<html>".to_vec()),
    ] {
        assert_eq!(
            pin_asset(&json, "2.4.0", Arch::X64),
            Err(WorkerError::ReleaseUnverifiable),
            "{case}"
        );
    }
}

#[test]
fn wrong_tag_draft_or_missing_architecture_is_not_found() {
    let name = Arch::X64.asset_name();
    let mut draft: serde_json::Value =
        serde_json::from_slice(&metadata("v2.4.0", asset(name, good_digest(), None))).unwrap();
    draft["draft"] = true.into();
    for json in [
        metadata("v2.3.9", asset(name, good_digest(), None)),
        draft.to_string().into_bytes(),
        metadata(
            "v2.4.0",
            asset(Arch::Arm64.asset_name(), good_digest(), None),
        ),
    ] {
        assert!(matches!(
            pin_asset(&json, "2.4.0", Arch::X64),
            Err(WorkerError::ReleaseNotFound(_))
        ));
    }
}

#[test]
fn versions_that_could_escape_a_url_or_path_are_rejected() {
    assert_eq!(validate_version("2.4.0-beta.1"), Ok(()));
    for bad in ["", "v2.4.0", "2.4.0/../x", "2.4 .0", "2.4.0;id"] {
        assert!(validate_version(bad).is_err(), "{bad}");
    }
}
