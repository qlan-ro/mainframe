//! Which running shell tasks are servers: a process they started listens on
//! a TCP port, and the task is not a test run or a build, which end by themselves.

use mainframe_types::background_task::last_command;

use crate::process::{Listeners, ProcessOps};

/// A process nested deeper than this under a task's shell is not looked for.
const MAX_DEPTH: usize = 32;
const WORK_WORDS: [&str; 17] = [
    "test",
    "tests",
    "e2e",
    "playwright",
    "cypress",
    "vitest",
    "jest",
    "pytest",
    "nextest",
    "mocha",
    "rspec",
    "karma",
    "tox",
    "verify",
    "build",
    "assemble",
    "compile",
];
const SERVE_WORDS: [&str; 5] = ["serve", "server", "dev", "preview", "start"];

/// Whether `command` ends by itself: a test run or a build. The first word that
/// says what it does decides, so `serve build` is a server. Flags, variables
/// and the folders of a path say nothing.
pub(crate) fn runs_tests_or_builds(command: &str) -> bool {
    last_command(command)
        .split_whitespace()
        .filter(|part| !part.starts_with('-') && !part.contains('='))
        .filter_map(|part| part.rsplit('/').next())
        .flat_map(|part| part.split(|c: char| !c.is_ascii_alphanumeric()))
        .find(|word| WORK_WORDS.contains(word) || SERVE_WORDS.contains(word))
        .is_some_and(|word| WORK_WORDS.contains(&word))
}

/// The lowest port that one of `writers` or a process under it listens on.
pub(crate) fn served_port(
    processes: &dyn ProcessOps,
    listeners: &Listeners,
    writers: &[u32],
) -> Option<u16> {
    listeners
        .iter()
        .filter(|&(&pid, _)| runs_under(processes, pid, writers))
        .flat_map(|(_, ports)| ports.iter().copied())
        .min()
}

fn runs_under(processes: &dyn ProcessOps, mut pid: u32, writers: &[u32]) -> bool {
    for _ in 0..MAX_DEPTH {
        if pid <= 1 || pid == std::process::id() {
            return false;
        }
        if writers.contains(&pid) {
            return true;
        }
        let Ok(Some(process)) = processes.inspect(pid) else {
            return false;
        };
        pid = process.parent;
    }
    false
}

#[cfg(test)]
#[path = "servers_tests.rs"]
mod tests;
