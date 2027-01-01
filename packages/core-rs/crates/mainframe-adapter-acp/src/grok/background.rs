use mainframe_adapter_api::adapter::InputQuiescence;
use std::{
    collections::HashSet,
    time::{Duration, Instant},
};

/// How long Grok may take to start the turn it announced; it takes milliseconds.
const WAKE: Duration = Duration::from_secs(3);

/// Work that outlives the turn that started it.
#[derive(Default)]
pub struct Background {
    agents: HashSet<String>,
    /// The agents those started, which only their own agent waits for.
    nested: HashSet<String>,
    commands: HashSet<String>,
    wakes_by: Option<Instant>,
}

impl Background {
    pub fn agent_started(&mut self, id: &str) {
        self.agents.insert(id.into());
    }
    pub fn holds_agent(&self, id: &str) -> bool {
        self.agents.contains(id) || self.nested.contains(id)
    }
    pub fn nested_started(&mut self, id: &str) {
        self.nested.insert(id.into());
    }
    pub fn nested_ended(&mut self, id: &str) {
        self.nested.remove(id);
    }
    pub fn command_started(&mut self, id: &str) {
        self.commands.insert(id.into());
    }
    pub fn ended(&mut self, id: &str, wakes: bool) {
        self.agents.remove(id);
        self.commands.remove(id);
        if wakes {
            self.wakes_by = Some(Instant::now() + WAKE);
        }
    }
    pub fn turn_started(&mut self) {
        self.wakes_by = None;
    }

    /// Only an agent holds the next message: a command may be a server left running.
    pub fn input(&self) -> InputQuiescence {
        if !self.agents.is_empty() {
            return InputQuiescence::Busy;
        }
        match self
            .wakes_by
            .map(|at| at.saturating_duration_since(Instant::now()))
        {
            Some(left) if !left.is_zero() => InputQuiescence::Settling(left),
            _ => InputQuiescence::Quiet,
        }
    }
    pub fn work(&self) -> InputQuiescence {
        if self.commands.is_empty() {
            self.input()
        } else {
            InputQuiescence::Busy
        }
    }
}
