//! Whether a shell command's deletes are spelled out and stay in a safe folder. A guard
//! against accidents, not a wall. It reads just enough shell to refuse when in doubt.

use std::fs::Metadata;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};

const DELETES: [&str; 5] = ["rm", "rmdir", "unlink", "shred", "srm"];
/// Words after which a simple command starts.
const LEADS: [&str; 9] = [
    "do", "then", "else", "if", "elif", "while", "until", "{", "!",
];
const BLANK: [char; 2] = [' ', '\t'];

/// `flagged`: Claude Code said the command holds a dangerous delete.
pub(super) fn may_run(command: &str, flagged: bool, places: &Places) -> bool {
    let named = count_words(command, |word| DELETES.contains(&word) || word == "-delete");
    if named == 0 {
        return !flagged;
    }
    // A link made first could lead the delete elsewhere.
    if count_words(command, |word| word == "ln") > 0 {
        return false;
    }
    let spelled_out = spelled_out_deletes(command);
    spelled_out.len() == named && spelled_out.iter().flatten().all(|path| places.hold(path))
}

/// Matching words anywhere in the text, quotes and heredocs included.
fn count_words(command: &str, matches: impl Fn(&str) -> bool) -> usize {
    let in_word = |c: char| c.is_alphanumeric() || matches!(c, '_' | '-');
    // In quoted code `\nrm` is a line break and then `rm`.
    let text = command.replace("\\n", " ").replace("\\t", " ");
    text.split(|c| !in_word(c))
        .filter(|word| matches(word))
        .count()
}

/// The paths of each delete that starts a simple command and names only literal, absolute paths.
fn spelled_out_deletes(command: &str) -> Vec<Vec<String>> {
    let mut found = Vec::new();
    let mut heredocs = Vec::new();
    let mut rest = command;
    let mut starts = true;
    while let Some(next) = rest.chars().next() {
        let after = &rest[next.len_utf8()..];
        if next == '\n' {
            rest = skip_heredocs(after, &mut heredocs);
            starts = true;
        } else if next.is_whitespace() {
            rest = after;
        } else if let Some(joined) = rest.strip_prefix("\\\n") {
            rest = joined;
        } else if matches!(next, ';' | '&' | '|' | '(') {
            rest = after;
            starts = true;
        } else if next == '#' {
            rest = &rest[rest.find('\n').unwrap_or(rest.len())..];
        } else if let Some(redirect) = rest.strip_prefix("<<") {
            rest = read_heredoc(redirect, &mut heredocs);
        } else if matches!(next, ')' | '<' | '>') {
            rest = after;
            starts = false;
        } else {
            let (word, tail) = rest.split_at(word_length(rest));
            rest = tail;
            if starts && DELETES.contains(&word) {
                found.extend(literal_paths(tail));
            }
            starts &= LEADS.contains(&word);
        }
    }
    found
}

/// The bytes up to the end of a word, its quoted parts included.
fn word_length(text: &str) -> usize {
    let mut quote = None;
    let mut escaped = false;
    for (at, c) in text.char_indices() {
        match quote {
            _ if escaped => escaped = false,
            Some('\'') if c != '\'' => {}
            _ if c == '\\' => escaped = true,
            Some(open) if c == open => quote = None,
            Some(_) => {}
            None if matches!(c, '\'' | '"') => quote = Some(c),
            None if c.is_whitespace() || ";&|()<>".contains(c) => return at,
            None => {}
        }
    }
    text.len()
}

/// Notes the heredoc that `<<` opened. `<<<` opens none.
fn read_heredoc<'a>(redirect: &'a str, heredocs: &mut Vec<String>) -> &'a str {
    if let Some(here_string) = redirect.strip_prefix('<') {
        return here_string;
    }
    let redirect = redirect.strip_prefix('-').unwrap_or(redirect);
    let redirect = redirect.trim_start_matches(BLANK);
    let (end, rest) = redirect.split_at(word_length(redirect));
    heredocs.push(end.replace(['\'', '"', '\\'], ""));
    rest
}

fn skip_heredocs<'a>(mut rest: &'a str, heredocs: &mut Vec<String>) -> &'a str {
    for end in heredocs.drain(..) {
        loop {
            let (line, tail) = rest.split_once('\n').unwrap_or((rest, ""));
            rest = tail;
            if line.trim_start_matches('\t') == end || tail.is_empty() {
                break;
            }
        }
    }
    rest
}

/// What follows a delete word, when it is only plain flags and literal, absolute paths.
fn literal_paths(mut arguments: &str) -> Option<Vec<String>> {
    let mut paths = Vec::new();
    loop {
        let next = arguments.trim_start_matches(BLANK);
        if next.starts_with("&>") {
            return None;
        }
        if next.is_empty() || next.starts_with(['\n', ';', '&', '|', ')']) {
            return (!paths.is_empty()).then_some(paths);
        }
        if next.len() == arguments.len() {
            return None;
        }
        let (word, tail) = next.split_at(word_length(next));
        arguments = tail;
        let is_flag =
            word.starts_with('-') && word.chars().all(|c| c.is_ascii_alphabetic() || c == '-');
        if !is_flag {
            paths.push(literal_path(word)?);
        }
    }
}

fn literal_path(word: &str) -> Option<String> {
    let mut path = String::new();
    let mut quote = None;
    for c in word.chars() {
        match quote {
            Some(open) if c == open => quote = None,
            None if matches!(c, '\'' | '"') => quote = Some(c),
            _ if "$`~*?[]{}\\\n".contains(c) => return None,
            None if !c.is_alphanumeric() && !"/._-+=:,@%".contains(c) => return None,
            _ => path.push(c),
        }
    }
    let literal = quote.is_none() && path.starts_with('/') && !path.contains("..");
    literal.then_some(path)
}

/// The folders a delete may reach into, and what it must leave alone. All paths are resolved.
pub(super) struct Places {
    safe: Vec<PathBuf>,
    /// Not to be deleted, nor a folder that holds them.
    kept: Vec<PathBuf>,
    git: Vec<PathBuf>,
}

impl Places {
    pub(super) fn of_chat(working: &str) -> Self {
        let temp = ["/tmp".into(), "/private/tmp".into(), std::env::temp_dir()];
        Self::new(Path::new(working), dirs::home_dir().as_deref(), &temp)
    }

    pub(super) fn new(working: &Path, home: Option<&Path>, temp: &[PathBuf]) -> Self {
        let home = home.and_then(|home| home.canonicalize().ok());
        let working = working.canonicalize().ok();
        let git = working.iter().map(|folder| folder.join(".git"));
        let git = git.flat_map(|git| [git.canonicalize().ok(), Some(git)]);
        let git = git.flatten().collect();
        let temp = temp.iter().filter_map(|folder| folder.canonicalize().ok());
        let folders: Vec<_> = working.into_iter().chain(temp).collect();
        let holds_home = |folder: &Path| home.as_ref().is_none_or(|home| home.starts_with(folder));
        let safe = folders.iter().filter(|folder| !holds_home(folder));
        Self {
            safe: safe.cloned().collect(),
            kept: folders.into_iter().chain(home).collect(),
            git,
        }
    }

    fn hold(&self, path: &str) -> bool {
        let path = Path::new(path);
        let Some(target) = resolve(path) else {
            return false;
        };
        self.safe.iter().any(|folder| target.starts_with(folder))
            && !self.kept.iter().any(|kept| kept.starts_with(&target))
            && !self.git.iter().any(|git| target.starts_with(git))
            && !is_named_git(path)
            && !is_named_git(&target)
            && holds_no_checkout(&target).unwrap_or(false)
    }
}

fn is_named_git(path: &Path) -> bool {
    path.file_name()
        .is_some_and(|name| name.eq_ignore_ascii_case(".git"))
}

/// Whether neither the target nor a folder directly in it is a git checkout or worktree.
fn holds_no_checkout(target: &Path) -> io::Result<bool> {
    let is_folder = found(target)?.is_some_and(|target| target.is_dir());
    if !is_folder {
        return Ok(true);
    }
    if found(&target.join(".git"))?.is_some() {
        return Ok(false);
    }
    for child in target.read_dir()? {
        let child = child?;
        if child.file_type()?.is_dir() && found(&child.path().join(".git"))?.is_some() {
            return Ok(false);
        }
    }
    Ok(true)
}

/// What is at the path, without following a link there. `None` when nothing is.
fn found(path: &Path) -> io::Result<Option<Metadata>> {
    match path.symlink_metadata() {
        Ok(metadata) => Ok(Some(metadata)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error),
    }
}

/// Follows the links that `rm` would. It removes a link itself unless a slash follows.
fn resolve(path: &Path) -> Option<PathBuf> {
    if path.is_symlink() {
        return Some(resolve_folder(path.parent()?)?.join(path.file_name()?));
    }
    resolve_folder(path)
}

fn resolve_folder(path: &Path) -> Option<PathBuf> {
    match path.canonicalize() {
        Ok(resolved) => Some(resolved),
        Err(error) if error.kind() == ErrorKind::NotFound && !path.is_symlink() => {
            Some(resolve_folder(path.parent()?)?.join(path.file_name()?))
        }
        Err(_) => None,
    }
}

#[cfg(test)]
#[path = "session_unattended_deletes_tests.rs"]
mod tests;
