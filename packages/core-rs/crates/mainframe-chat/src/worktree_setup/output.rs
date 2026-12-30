use std::collections::VecDeque;

use mainframe_runtime::ansi::strip_ansi;

const MAX_LINES: usize = 100;
const MAX_LINE: usize = 1000;

/// The end of what the commands printed, as a terminal would still show it.
#[derive(Default)]
pub(super) struct Output {
    lines: VecDeque<String>,
    /// Bytes of a line that is not over yet.
    partial: Vec<u8>,
}

impl Output {
    pub(super) fn command(&mut self, line: &str) {
        self.end_line();
        self.add(format!("$ {line}"));
    }

    pub(super) fn push(&mut self, chunk: &[u8]) {
        for byte in chunk {
            match byte {
                b'\n' | b'\r' => self.end_line(),
                _ if self.partial.len() < MAX_LINE => self.partial.push(*byte),
                _ => {}
            }
        }
    }

    pub(super) fn text(&self) -> String {
        let shown = self.lines.iter().cloned();
        let partial = line(&self.partial);
        let all = shown.chain((!partial.is_empty()).then_some(partial));
        all.collect::<Vec<_>>().join("\n")
    }

    fn end_line(&mut self) {
        let line = line(&std::mem::take(&mut self.partial));
        if !line.is_empty() {
            self.add(line);
        }
    }

    /// A progress line takes the place of the one before it.
    fn add(&mut self, line: String) {
        const PROGRESS: &str = "Progress: ";
        let last = self.lines.back();
        if line.starts_with(PROGRESS) && last.is_some_and(|last| last.starts_with(PROGRESS)) {
            self.lines.pop_back();
        }
        self.lines.push_back(line);
        if self.lines.len() > MAX_LINES {
            self.lines.pop_front();
        }
    }
}

fn line(bytes: &[u8]) -> String {
    strip_ansi(&String::from_utf8_lossy(bytes))
        .trim_end()
        .to_owned()
}
