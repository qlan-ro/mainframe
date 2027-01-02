use std::cell::{Cell, RefCell};
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::{Duration, Instant};

use super::supervisor::{Helper, Launcher, Supervisor, MAX_QUICK_ENDS, STEADY};
use super::Status;

#[derive(Default)]
struct Process {
    ended: Cell<bool>,
    asked_to_quit: Cell<u32>,
}

impl Helper for Rc<Process> {
    fn has_ended(&self) -> bool {
        self.ended.get()
    }

    fn quit(&self) {
        self.asked_to_quit.set(self.asked_to_quit.get() + 1);
    }
}

#[derive(Default)]
struct Mac {
    missing: Cell<bool>,
    refuses: Cell<bool>,
    data_dir: RefCell<PathBuf>,
    started_in: RefCell<Vec<PathBuf>>,
    started: RefCell<Vec<Rc<Process>>>,
}

impl Mac {
    fn starts(&self) -> usize {
        self.started.borrow().len()
    }

    fn latest(&self) -> Rc<Process> {
        self.started.borrow().last().unwrap().clone()
    }
}

impl Launcher for Rc<Mac> {
    fn is_installed(&self) -> bool {
        !self.missing.get()
    }

    fn data_dir(&self) -> PathBuf {
        self.data_dir.borrow().clone()
    }

    fn launch(&self, data_dir: &Path) -> Result<Box<dyn Helper>, String> {
        if self.refuses.get() {
            return Err("damaged".into());
        }
        self.started.borrow_mut().push(Rc::default());
        self.started_in.borrow_mut().push(data_dir.into());
        Ok(Box::new(self.latest()))
    }
}

struct Rig {
    mac: Rc<Mac>,
    supervisor: Supervisor<Rc<Mac>>,
    now: Instant,
}

impl Rig {
    fn new() -> Self {
        let mac = Rc::new(Mac::default());
        Self {
            supervisor: Supervisor::new(mac.clone()),
            mac,
            now: Instant::now(),
        }
    }

    fn after(&mut self, seconds: u64, wanted: bool) -> Status {
        self.now += Duration::from_secs(seconds);
        self.supervisor.tick(self.now, wanted)
    }

    /// Ends every helper as soon as it runs, until the status is `Failed`.
    /// Returns when each one started, in seconds.
    fn end_until_it_gives_up(&mut self) -> Vec<u64> {
        let begin = self.now;
        let mut starts = Vec::new();
        for _ in 0..1000 {
            match self.after(1, true) {
                Status::Running => {
                    starts.push((self.now - begin).as_secs());
                    self.mac.latest().ended.set(true);
                }
                Status::Failed => return starts,
                _ => {}
            }
        }
        panic!("it never gave up");
    }
}

#[test]
fn runs_one_helper_while_the_setting_is_on_and_quits_it_once_after() {
    let mut rig = Rig::new();
    assert_eq!(rig.after(0, false), Status::Off);
    assert_eq!(rig.mac.starts(), 0);

    assert_eq!(rig.after(3, true), Status::Running);
    assert_eq!(rig.after(3, true), Status::Running);
    assert_eq!(rig.mac.starts(), 1);

    assert_eq!(rig.after(3, false), Status::Off);
    assert_eq!(rig.after(3, false), Status::Off);
    assert_eq!(rig.mac.latest().asked_to_quit.get(), 1);
}

#[test]
fn a_helper_that_still_quits_is_replaced_only_once_it_is_gone() {
    let mut rig = Rig::new();
    rig.after(0, true);
    rig.after(3, false);
    assert_eq!(rig.after(3, true), Status::Starting);
    assert_eq!(rig.mac.starts(), 1);

    rig.mac.latest().ended.set(true);
    assert_eq!(rig.after(3, true), Status::Running);
    assert_eq!(rig.mac.starts(), 2);
}

#[test]
fn a_daemon_in_another_folder_gets_a_helper_there_once_the_old_one_is_gone() {
    let mut rig = Rig::new();
    let move_to = |dir: &str| *rig.mac.data_dir.borrow_mut() = dir.into();
    move_to("/one");
    rig.supervisor.tick(rig.now, true);
    move_to("/two");
    assert_eq!(rig.after(3, true), Status::Starting);
    assert_eq!(rig.after(3, true), Status::Starting);
    assert_eq!(rig.mac.latest().asked_to_quit.get(), 1);

    rig.mac.latest().ended.set(true);
    assert_eq!(rig.after(3, true), Status::Running);
    assert_eq!(
        *rig.mac.started_in.borrow(),
        ["/one", "/two"].map(PathBuf::from)
    );
}

#[test]
fn a_helper_follows_when_a_link_to_the_folder_leads_elsewhere() {
    let root = crate::env_boot::test_support::scratch_dir("helper-link");
    let link = root.join("data");
    let lead_to = |name: &str| {
        let _ = std::fs::remove_file(&link);
        std::fs::create_dir_all(root.join(name)).unwrap();
        std::os::unix::fs::symlink(root.join(name), &link).unwrap();
    };
    let mut rig = Rig::new();
    *rig.mac.data_dir.borrow_mut() = link.clone();
    lead_to("one");
    rig.supervisor.tick(rig.now, true);
    assert_eq!(rig.after(3, true), Status::Running);
    lead_to("two");
    assert_eq!(rig.after(3, true), Status::Starting);
    assert_eq!(rig.mac.latest().asked_to_quit.get(), 1);
    std::fs::remove_dir_all(&root).unwrap();
}

#[test]
fn a_helper_that_keeps_ending_is_started_ever_later_and_then_no_more() {
    let mut rig = Rig::new();
    let starts = rig.end_until_it_gives_up();
    assert_eq!(starts.len(), MAX_QUICK_ENDS as usize);
    let waits: Vec<u64> = starts.windows(2).map(|pair| pair[1] - pair[0]).collect();
    assert!(waits.windows(2).all(|pair| pair[0] < pair[1]), "{waits:?}");
    assert_eq!(rig.after(3600, true), Status::Failed);
    assert_eq!(rig.mac.starts(), starts.len());

    rig.supervisor.forget_failures();
    assert_eq!(rig.after(1, true), Status::Running);
}

#[test]
fn switching_off_and_on_starts_a_helper_that_was_given_up_on() {
    let mut rig = Rig::new();
    rig.end_until_it_gives_up();
    rig.after(3, false);
    assert_eq!(rig.after(3, true), Status::Running);
}

#[test]
fn ends_with_long_runs_between_them_never_add_up() {
    let mut rig = Rig::new();
    for _ in 0..MAX_QUICK_ENDS * 2 {
        assert_eq!(rig.after(3, true), Status::Running);
        rig.now += STEADY;
        rig.mac.latest().ended.set(true);
        assert_eq!(rig.after(0, true), Status::Starting);
    }
}

#[test]
fn an_app_without_the_helper_says_so_and_starts_nothing() {
    let mut rig = Rig::new();
    rig.mac.missing.set(true);
    assert_eq!(rig.after(0, true), Status::Missing);
    assert_eq!(rig.after(3, false), Status::Off);
    assert_eq!(rig.mac.starts(), 0);
}

#[test]
fn a_helper_macos_refuses_to_open_counts_as_one_that_ended() {
    let mut rig = Rig::new();
    rig.mac.refuses.set(true);
    assert_eq!(rig.after(0, true), Status::Starting);
    assert!(rig.end_until_it_gives_up().is_empty());
}
