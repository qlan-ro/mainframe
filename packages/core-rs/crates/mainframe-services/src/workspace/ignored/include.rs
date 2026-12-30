use std::collections::HashSet;
use std::path::Path;

use super::{INCLUDE_FILE, has_include_file, kept_files};

/// Makes `.worktreeinclude` name exactly `files`. Its other lines stay: a file
/// that one of them names and `files` does not gets a `!` line of its own.
pub async fn keep_ignored(project: &str, files: &[String]) -> std::io::Result<()> {
    let path = Path::new(project).join(INCLUDE_FILE);
    let linked = tokio::fs::symlink_metadata(&path).await;
    if linked.is_ok_and(|found| found.is_symlink()) {
        let why = format!("{INCLUDE_FILE} is a link, so it was left as it is.");
        return Err(std::io::Error::other(why));
    }
    let wanted: HashSet<String> = files.iter().cloned().collect();
    if !has_include_file(project).await {
        return tokio::fs::write(&path, lines(files.iter().map(|file| rule(file)))).await;
    }
    let before = named(project).await?;
    let mut changed: Vec<&String> = before.symmetric_difference(&wanted).collect();
    changed.sort();
    if changed.is_empty() {
        return Ok(());
    }
    let own: HashSet<String> = changed
        .iter()
        .flat_map(|file| [(*file).clone(), rule(file), format!("!{}", rule(file))])
        .collect();
    let text = tokio::fs::read_to_string(&path).await?;
    let others = text.lines().filter(|line| !own.contains(*line));
    let mut text = lines(others.map(str::to_owned));
    tokio::fs::write(&path, &text).await?;

    let now = named(project).await?;
    let missing = wanted.difference(&now).map(|file| rule(file));
    let extra = now
        .difference(&wanted)
        .map(|file| format!("!{}", rule(file)));
    let mut added: Vec<String> = missing.chain(extra).collect();
    added.sort();
    text.push_str(&lines(added.into_iter()));
    tokio::fs::write(&path, text).await
}

async fn named(project: &str) -> std::io::Result<HashSet<String>> {
    let kept = kept_files(project).await.map_err(std::io::Error::other)?;
    Ok(kept.unwrap_or_default())
}

fn lines(lines: impl Iterator<Item = String>) -> String {
    lines.map(|line| line + "\n").collect()
}

/// The pattern that names this one file.
fn rule(file: &str) -> String {
    let mut rule = String::from("/");
    for c in file.chars() {
        if matches!(c, '\\' | '*' | '?' | '[' | ' ') {
            rule.push('\\');
        }
        rule.push(c);
    }
    rule
}
