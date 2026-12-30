//! Whether a shell command is only plain deletes in a safe folder. A guard against
//! accidents, not a wall. Anything beside the deletes could change what their paths mean.

use std::fs::Metadata;
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};

/// Matched in any case, because a Mac's disk finds `RM` too.
const DELETES: [&str; 11] = [
    "rm",
    "rmdir",
    "unlink",
    "shred",
    "srm",
    "-delete",
    "remove-item",
    "rimraf",
    "rmtree",
    "rmsync",
    "rm_rf",
];
/// Too common as words to look for in other shells.
const POWERSHELL_DELETES: [&str; 4] = ["ri", "rd", "del", "erase"];
const BLANK: [char; 2] = [' ', '\t'];

/// `flagged`: Claude Code said the command holds a dangerous delete.
pub(super) fn may_run(tool: &str, command: &str, flagged: bool, places: &Places) -> bool {
    if !names_a_delete(tool, command) {
        return !flagged;
    }
    only_plain_deletes(command).is_some_and(|paths| paths.iter().all(|path| places.hold(path)))
}

/// Looks anywhere in the text, quotes and heredocs included.
fn names_a_delete(tool: &str, command: &str) -> bool {
    let in_word = |c: char| c.is_alphanumeric() || matches!(c, '_' | '-');
    // In quoted code `\nrm` is a line break and then `rm`.
    let text = command.replace("\\n", " ").replace("\\t", " ");
    text.to_ascii_lowercase()
        .split(|c| !in_word(c))
        .any(|word| {
            DELETES.contains(&word) || (tool == "PowerShell" && POWERSHELL_DELETES.contains(&word))
        })
}

/// Every path deleted, when the command is nothing but plain deletes one after another.
fn only_plain_deletes(command: &str) -> Option<Vec<String>> {
    let mut paths = Vec::new();
    let mut rest = command.trim_ascii();
    while !rest.is_empty() {
        rest = plain_delete(rest, &mut paths)?.trim_ascii_start();
    }
    Some(paths)
}

/// Reads one delete with only known flags and literal, absolute paths. Returns what follows it.
fn plain_delete<'a>(command: &'a str, paths: &mut Vec<String>) -> Option<&'a str> {
    let (name, mut rest) = command.split_at(word_length(command));
    if !matches!(name, "rm" | "rmdir" | "unlink") {
        return None;
    }
    let before = paths.len();
    let mut flags_ended = false;
    loop {
        rest = rest.trim_start_matches(BLANK);
        let end = ["&&", ";", "\n"]
            .iter()
            .find_map(|end| rest.strip_prefix(end));
        if let Some(rest) = end.or(rest.is_empty().then_some(rest)) {
            return (paths.len() > before).then_some(rest);
        }
        let (word, tail) = rest.split_at(word_length(rest));
        rest = tail;
        // After the first path, a Mac's `rm` takes a flag for a file too.
        if flags_ended || !is_flag(name, word) {
            flags_ended = true;
            paths.push(literal_path(word)?);
        }
        flags_ended |= word == "--";
    }
}

/// `rmdir -p` would also remove the folders above, so only `rm` gets flags.
fn is_flag(name: &str, word: &str) -> bool {
    let short = |flags: &str| !flags.is_empty() && flags.chars().all(|flag| "rRfdv".contains(flag));
    let long = ["--recursive", "--force", "--dir", "--verbose"];
    word == "--"
        || (name == "rm" && (long.contains(&word) || word.strip_prefix('-').is_some_and(short)))
}

/// The bytes up to the end of a word, its quoted parts included.
fn word_length(text: &str) -> usize {
    let mut quote = None;
    let ends = |c: char| match quote {
        Some(open) => {
            if c == open {
                quote = None;
            }
            false
        }
        None if matches!(c, '\'' | '"') => {
            quote = Some(c);
            false
        }
        None => c.is_whitespace() || ";&|()<>".contains(c),
    };
    text.find(ends).unwrap_or(text.len())
}

fn literal_path(word: &str) -> Option<String> {
    let mut path = String::new();
    let mut quote = None;
    for c in word.chars() {
        match quote {
            Some(open) if c == open => quote = None,
            None if matches!(c, '\'' | '"') => quote = Some(c),
            _ if c.is_control() || "$`~*?[]{}\\".contains(c) => return None,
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
