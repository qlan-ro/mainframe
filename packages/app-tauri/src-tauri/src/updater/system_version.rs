//! Passes over a release that needs a newer macOS than this Mac has.

use serde_json::Value;

/// Optional field of `latest.json`, such as `"13.0"`. Versions of the app that don't know it ignore it.
const FIELD: &str = "minimum_system_version";

type Version = [u64; 3];

pub(super) fn runs_here(release: &Value) -> bool {
    current().is_none_or(|mac| runs_on(release, mac))
}

fn runs_on(release: &Value, mac: Version) -> bool {
    let needed = match release.get(FIELD) {
        None | Some(Value::Null) => return true,
        Some(needed) => needed,
    };
    let Some(version) = needed.as_str().and_then(parse) else {
        tracing::warn!(%needed, "skipped an update whose minimum macOS is unreadable");
        return false;
    };
    if version > mac {
        tracing::info!(%needed, ?mac, "skipped an update that needs a newer macOS");
    }
    version <= mac
}

fn parse(text: &str) -> Option<Version> {
    let mut version = [0; 3];
    for (index, part) in text.trim().split('.').enumerate() {
        *version.get_mut(index)? = part.parse().ok()?;
    }
    Some(version)
}

#[cfg(target_os = "macos")]
fn current() -> Option<Version> {
    let version = objc2_foundation::NSProcessInfo::processInfo().operatingSystemVersion();
    let part = |number: isize| u64::try_from(number).ok();
    Some([
        part(version.majorVersion)?,
        part(version.minorVersion)?,
        part(version.patchVersion)?,
    ])
}

#[cfg(not(target_os = "macos"))]
fn current() -> Option<Version> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn compares_the_needed_macos_with_this_one() {
        for (needed, mac, runs) in [
            (json!("13.0"), [12, 7, 6], false),
            (json!("13.0"), [13, 0, 0], true),
            (json!("13"), [26, 1, 0], true),
            (json!("13.10"), [13, 9, 0], false),
            (json!("13.3.1"), [13, 3, 0], false),
            (json!(null), [11, 0, 0], true),
            (json!("Ventura"), [26, 0, 0], false),
            (json!(13), [26, 0, 0], false),
        ] {
            let release = json!({ "version": "3.0.0", FIELD: needed });
            assert_eq!(runs_on(&release, mac), runs, "{needed} on {mac:?}");
        }
        assert!(runs_on(&json!({ "version": "3.0.0" }), [11, 0, 0]));
    }
}
