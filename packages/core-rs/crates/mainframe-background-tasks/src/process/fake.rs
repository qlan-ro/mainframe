//! An in-memory process table for tests: processes have parents, hold files
//! open and react to signals, so tests assert what survived.

use std::collections::{BTreeMap, HashSet};
use std::io;
use std::sync::{Arc, Mutex, MutexGuard};

use mainframe_runtime::process::Signal;
use mainframe_types::BoxFuture;
use mainframe_types::sync::LockExt as _;

use super::{
    Inspection, InspectionError, Listeners, LsofError, ProcessIdentity, ProcessOps, Writers,
};
use mainframe_runtime::process::identity::{ProcessInfo, StartTime};

/// Passed to [`FakeProcess::writes`] for a process that writes every file.
pub(crate) const EVERY_FILE: &str = "*";
const INIT: u32 = 1;

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum OnTerm {
    Exit,
    Ignore,
    /// Exits, and an unrelated process gets its pid.
    ExitAndReusePid,
}

#[derive(Clone)]
pub(crate) struct FakeProcess {
    parent: u32,
    started: u64,
    writes: Vec<String>,
    ports: Vec<u16>,
    cwd: Option<String>,
    on_term: OnTerm,
    protected: bool,
    unverifiable: bool,
}

impl FakeProcess {
    pub(crate) fn new() -> Self {
        Self {
            parent: INIT,
            started: 100,
            writes: Vec::new(),
            ports: Vec::new(),
            cwd: None,
            on_term: OnTerm::Exit,
            protected: false,
            unverifiable: false,
        }
    }

    pub(crate) fn writes(mut self, file: &str) -> Self {
        self.writes.push(file.to_owned());
        self
    }

    pub(crate) fn listens(mut self, port: u16) -> Self {
        self.ports.push(port);
        self
    }

    pub(crate) fn working_in(mut self, dir: &str) -> Self {
        self.cwd = Some(dir.to_owned());
        self
    }

    pub(crate) fn child_of(mut self, parent: u32) -> Self {
        self.parent = parent;
        self
    }

    pub(crate) fn on_term(mut self, on_term: OnTerm) -> Self {
        self.on_term = on_term;
        self
    }

    /// Every signal to it fails with EPERM.
    pub(crate) fn protected(mut self) -> Self {
        self.protected = true;
        self
    }

    /// Its start time cannot be read.
    pub(crate) fn unverifiable(mut self) -> Self {
        self.unverifiable = true;
        self
    }
}

type OnProbe = Box<dyn FnMut(&mut Table, &[String]) + Send>;

#[derive(Default)]
pub(crate) struct Table {
    processes: BTreeMap<u32, FakeProcess>,
    missing_files: HashSet<String>,
    probes: Vec<Vec<String>>,
    probe_failure: Option<(usize, LsofError)>,
    children_fail: bool,
    signals: Vec<(u32, Signal)>,
}

impl Table {
    pub(crate) fn insert(&mut self, pid: u32, process: FakeProcess) {
        self.processes.insert(pid, process);
    }

    fn exit(&mut self, pid: u32) {
        self.processes.remove(&pid);
        for process in self.processes.values_mut() {
            if process.parent == pid {
                process.parent = INIT;
            }
        }
    }
}

#[derive(Default)]
pub(crate) struct FakeProcesses {
    table: Mutex<Table>,
    on_probe: Mutex<Option<OnProbe>>,
}

impl FakeProcesses {
    pub(crate) fn new(processes: impl IntoIterator<Item = (u32, FakeProcess)>) -> Arc<Self> {
        let fake = Self::default();
        fake.table().processes.extend(processes);
        Arc::new(fake)
    }

    pub(crate) fn table(&self) -> MutexGuard<'_, Table> {
        self.table.lock_recover()
    }

    pub(crate) fn exit(&self, pid: u32) {
        self.table().exit(pid);
    }

    /// Every probe from the `nth` (0-based) on fails.
    pub(crate) fn fail_probes_from(&self, nth: usize, error: LsofError) {
        self.table().probe_failure = Some((nth, error));
    }

    pub(crate) fn fail_child_lookups(&self) {
        self.table().children_fail = true;
    }

    pub(crate) fn remove_file(&self, file: &str) {
        self.table().missing_files.insert(file.to_owned());
    }

    /// Runs before each probe is answered.
    pub(crate) fn on_probe(&self, hook: impl FnMut(&mut Table, &[String]) + Send + 'static) {
        *self.on_probe.lock_recover() = Some(Box::new(hook));
    }

    /// The files of each probe so far.
    pub(crate) fn probes(&self) -> Vec<Vec<String>> {
        self.table().probes.clone()
    }

    /// Every signal sent, in order.
    pub(crate) fn signals(&self) -> Vec<(u32, Signal)> {
        self.table().signals.clone()
    }

    pub(crate) fn alive(&self) -> Vec<u32> {
        self.table().processes.keys().copied().collect()
    }
}

impl ProcessOps for FakeProcesses {
    fn writers(&self, files: Vec<String>) -> BoxFuture<'_, Result<Writers, LsofError>> {
        Box::pin(async move {
            let mut table = self.table();
            if let Some(hook) = self.on_probe.lock_recover().as_mut() {
                hook(&mut table, &files);
            }
            let nth = table.probes.len();
            table.probes.push(files.clone());
            if let Some((from, error)) = &table.probe_failure
                && nth >= *from
            {
                return Err(error.clone());
            }
            let present = files
                .into_iter()
                .filter(|file| !table.missing_files.contains(file));
            Ok(present
                .map(|file| {
                    let writers = table
                        .processes
                        .iter()
                        .filter(|(_, process)| {
                            process.writes.iter().any(|w| *w == file || w == EVERY_FILE)
                        })
                        .map(|(&pid, _)| pid)
                        .collect();
                    (file, writers)
                })
                .collect())
        })
    }

    fn listeners(&self) -> BoxFuture<'_, Result<Listeners, LsofError>> {
        let table = self.table();
        let processes = table.processes.iter();
        let found = processes
            .filter(|(_, process)| !process.ports.is_empty())
            .map(|(&pid, process)| (pid, process.ports.clone()))
            .collect();
        Box::pin(async { Ok(found) })
    }

    fn inspect(&self, pid: u32) -> Inspection {
        let table = self.table();
        let Some(process) = table.processes.get(&pid) else {
            return Ok(None);
        };
        if process.unverifiable {
            return Err(InspectionError);
        }
        Ok(Some(ProcessInfo {
            identity: ProcessIdentity {
                pid,
                started: StartTime(process.started, 0),
            },
            parent: process.parent,
        }))
    }

    fn children(&self, pid: u32) -> BoxFuture<'_, io::Result<Vec<u32>>> {
        Box::pin(async move {
            let table = self.table();
            if table.children_fail {
                return Err(io::Error::other("exited with 2"));
            }
            let children = table.processes.iter();
            Ok(children
                .filter(|(_, process)| process.parent == pid)
                .map(|(&child, _)| child)
                .collect())
        })
    }

    fn signal(&self, identity: ProcessIdentity, signal: Signal) -> io::Result<bool> {
        if !self.is_running(identity).map_err(io::Error::other)? {
            return Ok(false);
        }
        let pid = identity.pid;
        let mut table = self.table();
        let process = table.processes[&pid].clone();
        if process.protected {
            return Err(io::ErrorKind::PermissionDenied.into());
        }
        table.signals.push((pid, signal));
        match (signal, process.on_term) {
            (Signal::Kill, _) | (_, OnTerm::Exit) => table.exit(pid),
            (_, OnTerm::Ignore) => {}
            (_, OnTerm::ExitAndReusePid) => {
                table.exit(pid);
                let mut unrelated = FakeProcess::new();
                unrelated.started = process.started + 1;
                table.insert(pid, unrelated);
            }
        }
        Ok(true)
    }

    fn command_name(&self, _pid: u32) -> BoxFuture<'_, String> {
        Box::pin(async { "node".to_owned() })
    }

    fn cwd(&self, pid: u32) -> BoxFuture<'_, Option<String>> {
        let cwd = self.table().processes.get(&pid).and_then(|p| p.cwd.clone());
        Box::pin(async { cwd })
    }
}
