use std::collections::VecDeque;
use std::path::{Path, PathBuf};

use mainframe_types::launch::{LaunchConfiguration, LaunchSource};
use serde_json::Value;

const FILE: &str = "package.json";
/// `packages/group/app` is as deep as a workspace usually goes.
const MAX_DEPTH: usize = 3;
const MAX_FOLDERS: usize = 1000;
const BUILD_OUTPUT: [&str; 6] = ["node_modules", "dist", "build", "out", "target", "vendor"];

/// Scripts that keep something running, the one to prefer in a package first.
const STARTS: [&str; 4] = ["dev", "develop", "start", "serve"];

struct Package {
    folder: String,
    manifest: Value,
}

pub(super) async fn read(root: &Path) -> Vec<LaunchConfiguration> {
    let packages = packages(root).await;
    let manager = package_manager(root, packages.first()).await;
    let mut launches: Vec<_> = packages
        .iter()
        .flat_map(|package| scripts(package, manager))
        .collect();
    launches.sort_by_key(|launch| !launch.source.as_ref().is_some_and(|source| source.start));
    launches
}

fn scripts(package: &Package, manager: &'static str) -> Vec<LaunchConfiguration> {
    let Some(scripts) = package.manifest["scripts"].as_object() else {
        return Vec::new();
    };
    let preferred = STARTS.iter().find(|name| scripts.contains_key(**name));
    let starts = |name: &str| name == "storybook" || Some(&name) == preferred;
    let mut names: Vec<&String> = scripts.keys().collect();
    names.sort_by_key(|name| !starts(name));
    let launch = |name: &String| {
        let source = LaunchSource {
            file: FILE.to_owned(),
            title: name.clone(),
            folder: Some(package.folder.clone()).filter(|folder| !folder.is_empty()),
            start: starts(name),
        };
        super::launch(manager, vec!["run".to_owned(), name.clone()], source)
    };
    names.into_iter().map(launch).collect()
}

/// The root's package first, then by depth and name. Hidden folders and what
/// a build writes hold no package of the project's own.
async fn packages(root: &Path) -> Vec<Package> {
    let mut found = Vec::new();
    let mut waiting = VecDeque::from([(PathBuf::new(), 0)]);
    let mut seen = 0;
    while let Some((folder, depth)) = waiting.pop_front() {
        seen += 1;
        if seen > MAX_FOLDERS {
            break;
        }
        let path = root.join(&folder);
        if let Some(manifest) = manifest(&path.join(FILE)).await {
            found.push(Package {
                folder: folder.to_string_lossy().into_owned(),
                manifest,
            });
        }
        if depth < MAX_DEPTH {
            let below = subfolders(&path).await.into_iter();
            waiting.extend(below.map(|name| (folder.join(name), depth + 1)));
        }
    }
    found
}

async fn manifest(path: &Path) -> Option<Value> {
    let raw = tokio::fs::read_to_string(path).await.ok()?;
    serde_json::from_str(&raw)
        .inspect_err(|error| tracing::debug!(%error, "package.json skipped"))
        .ok()
}

async fn subfolders(path: &Path) -> Vec<String> {
    let mut names = Vec::new();
    let Ok(mut entries) = tokio::fs::read_dir(path).await else {
        return names;
    };
    while let Ok(Some(entry)) = entries.next_entry().await {
        let name = entry.file_name().to_string_lossy().into_owned();
        // `file_type` does not follow a link, so nothing outside the project is read.
        let folder = entry.file_type().await.is_ok_and(|kind| kind.is_dir());
        if folder && !name.starts_with('.') && !BUILD_OUTPUT.contains(&name.as_str()) {
            names.push(name);
        }
    }
    names.sort();
    names
}

async fn package_manager(root: &Path, first: Option<&Package>) -> &'static str {
    const KNOWN: [&str; 4] = ["pnpm", "yarn", "bun", "npm"];
    let named = first.and_then(|package| package.manifest["packageManager"].as_str());
    let named = named.and_then(|named| named.split('@').next());
    if let Some(known) = KNOWN.into_iter().find(|known| Some(*known) == named) {
        return known;
    }
    for (lock, manager) in [
        ("pnpm-lock.yaml", "pnpm"),
        ("yarn.lock", "yarn"),
        ("bun.lock", "bun"),
        ("bun.lockb", "bun"),
    ] {
        if tokio::fs::try_exists(root.join(lock))
            .await
            .unwrap_or(false)
        {
            return manager;
        }
    }
    "npm"
}
