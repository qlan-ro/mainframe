//! Content and file-name search reimplemented in-process on ripgrep's own
//! library crates (`ignore` + `grep-searcher` + `grep-regex`, pinned to the
//! versions shipped in ripgrep 16.0.0) instead of shelling out to a
//! resolved `rg` binary. Search therefore always works; no route needs a
//! fallback for a missing `rg` binary.

use std::path::Path;

use grep_regex::RegexMatcherBuilder;
use grep_searcher::{BinaryDetection, SearcherBuilder};
use ignore::WalkBuilder;
use mainframe_types::search::SearchContentResult;

use crate::fs_utils::{has_binary_extension, is_ignored_dir, relative};
use crate::own_files::OwnFiles;
use sink::ContentSink;

mod listing;
mod sink;

const DEFAULT_MAX_RESULTS: usize = 200;
const DEFAULT_MAX_FILE_SIZE: u64 = 1024 * 1024; // "1M", matches the old CLI default.

/// Options for [`search_with_ripgrep`]. `None` fields take the defaults above.
#[derive(Debug, Clone, Default)]
pub struct RipgrepOptions {
    pub max_results: Option<usize>,
    pub pattern: Pattern,
    pub include_ignored: bool,
    /// Folders the walk leaves out.
    pub own_files: OwnFiles,
}

#[derive(Debug, Clone, Copy, Default)]
pub enum Pattern {
    #[default]
    Literal,
    Regex,
}

/// Case-insensitive content search under `scope_path`, capped at
/// `max_results` total hits (50 per file). Gitignore/hidden-file rules apply
/// unless `include_ignored`. Runs off the async runtime via `spawn_blocking`
/// since `ignore`/`grep-searcher` are synchronous.
pub(crate) async fn search_with_ripgrep(
    scope_path: &str,
    query: &str,
    opts: &RipgrepOptions,
) -> Vec<SearchContentResult> {
    let scope_path = scope_path.to_string();
    let query = query.to_string();
    let opts = opts.clone();
    match tokio::task::spawn_blocking(move || search_blocking(&scope_path, &query, &opts)).await {
        Ok(results) => results,
        Err(err) => {
            tracing::warn!(error = %err, "content search task failed");
            Vec::new()
        }
    }
}

fn content_walk(scope_path: &str, opts: &RipgrepOptions) -> WalkBuilder {
    let mut builder = WalkBuilder::new(scope_path);
    builder
        .require_git(false)
        .max_filesize(Some(DEFAULT_MAX_FILE_SIZE));
    if opts.include_ignored {
        disable_ignore_rules(&mut builder);
    }

    let is_own = opts.own_files.root_test();
    builder.filter_entry(move |entry| !is_own(entry.path()));
    builder
}

fn search_blocking(
    scope_path: &str,
    query: &str,
    opts: &RipgrepOptions,
) -> Vec<SearchContentResult> {
    let matcher = match RegexMatcherBuilder::new()
        .case_insensitive(true)
        .fixed_strings(matches!(opts.pattern, Pattern::Literal))
        .build(query)
    {
        Ok(m) => m,
        Err(_) => {
            tracing::warn!("invalid search pattern");
            return Vec::new();
        }
    };
    let max_results = opts.max_results.unwrap_or(DEFAULT_MAX_RESULTS);
    let mut searcher = SearcherBuilder::new()
        .line_number(true)
        .binary_detection(BinaryDetection::quit(0))
        .build();
    let base = Path::new(scope_path);
    let mut results = Vec::new();

    for entry in content_walk(scope_path, opts).build() {
        if results.len() >= max_results {
            break;
        }
        let Ok(entry) = entry else { continue };
        if !entry.file_type().map(|ft| ft.is_file()).unwrap_or(false) {
            continue;
        }
        let rel_file = relative(base, entry.path());
        if has_binary_extension(&rel_file) {
            continue;
        }
        let mut sink = ContentSink {
            matcher: &matcher,
            rel_file: &rel_file,
            results: &mut results,
            max_results,
            hits_in_file: 0,
        };
        if let Err(err) = searcher.search_path(&matcher, entry.path(), &mut sink) {
            tracing::warn!(error = %err, file = %entry.path().display(), "content search failed for file");
        }
    }
    results
}

/// Disables every ignore mechanism (`.gitignore`, global/local excludes,
/// hidden-file skip) — mirrors the old CLI's `--no-ignore --hidden`.
fn disable_ignore_rules(builder: &mut WalkBuilder) {
    builder
        .hidden(false)
        .ignore(false)
        .git_ignore(false)
        .git_global(false)
        .git_exclude(false)
        .parents(false);
}

/// Options for [`list_files_with_ripgrep`].
#[derive(Debug, Clone, Default, PartialEq, Eq, Hash)]
pub struct ListFilesOptions {
    pub include_ignored: bool,
    pub use_builtin_ignore_only: bool,
}

/// Lists files under `dir_path`, relative to it. `use_builtin_ignore_only`
/// skips `.gitignore` (surfacing gitignored config files like `.env`) but
/// still excludes the project's ignored directories; `include_ignored`
/// disables every ignore rule outright. Searches typed in a row share one walk.
pub(crate) async fn list_files_with_ripgrep(
    dir_path: &str,
    opts: &ListFilesOptions,
) -> listing::Files {
    let key = (dir_path.to_string(), opts.clone());
    let (dir_path, opts) = key.clone();
    listing::shared(key, move || list_files_blocking(&dir_path, &opts)).await
}

fn list_files_blocking(dir_path: &str, opts: &ListFilesOptions) -> Vec<String> {
    let mut builder = WalkBuilder::new(dir_path);
    builder.require_git(false);
    if opts.use_builtin_ignore_only {
        disable_ignore_rules(&mut builder);
        // .gitignore is off, so surface gitignored config files — but still
        // skip build-artifact dirs (node_modules, target, ...) by name.
        builder.filter_entry(|entry| {
            entry.depth() == 0
                || entry
                    .file_name()
                    .to_str()
                    .map(|name| !is_ignored_dir(name))
                    .unwrap_or(true)
        });
    } else if opts.include_ignored {
        disable_ignore_rules(&mut builder);
    }

    let base = Path::new(dir_path);
    builder
        .build()
        .filter_map(Result::ok)
        .filter(|e| e.file_type().map(|ft| ft.is_file()).unwrap_or(false))
        .map(|e| relative(base, e.path()))
        .collect()
}

#[cfg(test)]
#[path = "ripgrep_tests.rs"]
mod tests;
