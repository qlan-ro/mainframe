//! Which running shell tasks are servers: a process they started listens on
//! a TCP port, and the task is not a test run, which starts a server to use it.

use crate::process::{Listeners, ProcessOps};

/// A process nested deeper than this under a task's shell is not looked for.
const MAX_DEPTH: usize = 32;
const TEST_WORDS: [&str; 6] = ["test", "tests", "e2e", "playwright", "cypress", "vitest"];

pub(crate) fn runs_tests(command: &str) -> bool {
    command
        .split(|c: char| !c.is_ascii_alphanumeric())
        .any(|word| TEST_WORDS.contains(&word))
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
