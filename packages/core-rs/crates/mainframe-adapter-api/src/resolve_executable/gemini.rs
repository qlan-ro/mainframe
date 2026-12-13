use super::*;
use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;

const HELPER: &str = "Gemini.app/Contents/Helpers/agy";
const GOOGLE_AGY: &str = r#"-R=anchor apple generic and identifier "agy" and certificate leaf[subject.OU] = "EQHXZ8M8AV""#;

pub(super) fn locations(adapter_id: &str) -> Vec<PathBuf> {
    if !cfg!(target_os = "macos") || adapter_id != "agy" {
        return Vec::new();
    }
    let mut roots = vec![PathBuf::from("/Applications")];
    if let Some(home) = std::env::home_dir().filter(|home| home.is_absolute()) {
        roots.push(home.join("Applications"));
    }
    roots
}

pub(super) async fn bundled(roots: &[PathBuf], run: &dyn Runner) -> Option<ResolvedExecutable> {
    for root in roots {
        let helper = root.join(HELPER);
        let Ok(meta) = tokio::fs::symlink_metadata(&helper).await else {
            continue;
        };
        if !meta.is_file() || meta.permissions().mode() & 0o111 == 0 {
            continue;
        }
        let Ok(path) = helper.into_os_string().into_string() else {
            continue;
        };
        let args = vec![
            "--verify".into(),
            "--strict".into(),
            GOOGLE_AGY.into(),
            path.clone(),
        ];
        if !run
            .run("/usr/bin/codesign".into(), args, VERSION_PROBE_TIMEOUT)
            .await
            .ok
        {
            continue;
        }
        let result = probe(path, ExecutableSource::Detected, run).await;
        if result.valid {
            return Some(result);
        }
    }
    None
}
