use std::fs::{File, OpenOptions};
use std::os::unix::process::ExitStatusExt as _;
use std::process::{ExitStatus, Stdio};

use super::super::{OsProcesses, ProcessOps as _, file_writers};
use super::*;
use mainframe_runtime::log_capture::LogCapture;

fn exited(raw_status: i32, stdout: &str, stderr: &str) -> Result<Output, ExecError> {
    Ok(Output {
        status: ExitStatus::from_raw(raw_status),
        stdout: stdout.into(),
        stderr: stderr.into(),
    })
}

#[test]
fn exit_codes_zero_and_one_are_answers_and_everything_else_is_a_typed_failure() {
    let spawn = |kind: std::io::ErrorKind| Err(ExecError::Spawn(kind.into()));
    let cases = [
        (exited(0, "p1\n", ""), Ok("p1\n".to_owned())),
        (exited(1 << 8, "", ""), Ok(String::new())),
        (exited(1 << 8, "", "cannot stat"), Err(LsofError::Exited(1))),
        (exited(2 << 8, "", ""), Err(LsofError::Exited(2))),
        (exited(9, "", ""), Err(LsofError::Killed)),
        (Err(ExecError::Timeout), Err(LsofError::TimedOut)),
        (
            spawn(std::io::ErrorKind::NotFound),
            Err(LsofError::NotInstalled),
        ),
        (
            spawn(std::io::ErrorKind::PermissionDenied),
            Err(LsofError::Failed("permission denied".to_owned())),
        ),
    ];
    for (result, expected) in cases {
        match (lsof_stdout(result), expected) {
            (Err(LsofError::Failed(_)), Err(LsofError::Failed(_))) => {}
            (actual, expected) => assert_eq!(actual, expected),
        }
    }
}

#[test]
fn counts_each_process_once_per_file_it_can_write() {
    let stdout = "p12\nf1\naw\ni7\nf2\nau\ni7\nf3\nar\ni8\n\
                  p34\nf1\nar\ni7\nf2\naw\ni8\n\
                  pabc\nf1\naw\ni7\n\
                  p56\nf1\na \ni7\nf2\ni8\n";
    assert_eq!(
        parse_writers(stdout),
        HashMap::from([(7, vec![12]), (8, vec![34])])
    );
}

#[test]
fn reads_the_ports_of_every_listening_process() {
    let stdout = "p12\nf3\nn*:4173\nf4\nn[::1]:24678\np34\nf9\nn127.0.0.1:80\nf10\nn*:*\n";
    assert_eq!(
        parse_listeners(stdout),
        HashMap::from([(12, vec![4173, 24678]), (34, vec![80])])
    );
}

#[tokio::test]
async fn a_real_listener_is_found_under_its_process() {
    let socket = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = socket.local_addr().unwrap().port();
    let path = ResolvedPath::from_value("/usr/sbin:/usr/bin:/sbin:/bin");
    match listeners(&path).await {
        Err(LsofError::NotInstalled) => {}
        found => assert!(found.unwrap()[&std::process::id()].contains(&port)),
    }
}

/// A real child writing `file`, as the CLI's background shells do.
fn writer_of(file: File) -> std::process::Child {
    let mut command = std::process::Command::new("/bin/cat");
    command.stdin(Stdio::piped()).stdout(file).spawn().unwrap()
}

fn path_of(dir: &tempfile::TempDir, name: &str) -> String {
    dir.path().join(name).to_str().unwrap().to_owned()
}

#[tokio::test]
async fn one_real_probe_attributes_writers_to_their_files() {
    let dir = tempfile::tempdir().unwrap();
    let [written, read, missing] = ["written", "read", "missing"].map(|name| path_of(&dir, name));
    let mut child = writer_of(File::create(&written).unwrap());
    File::create(&read).unwrap();
    let _reader = OpenOptions::new().read(true).open(&read).unwrap();

    let processes = OsProcesses::new(ResolvedPath::from_value("/usr/sbin:/usr/bin:/sbin:/bin"));
    let probe = processes.writers(vec![written.clone(), read.clone(), missing.clone()]);
    let writers = probe.await;
    let gone = file_writers(&processes, &missing).await;
    drop(child.stdin.take());
    child.wait().unwrap();

    if writers == Err(LsofError::NotInstalled) {
        return;
    }
    let writers = writers.unwrap();
    assert_eq!(writers[&written], [child.id()]);
    assert!(writers[&read].is_empty());
    assert!(!writers.contains_key(&missing));
    assert_eq!(gone, Err(LsofError::FileMissing));
}

#[tokio::test]
async fn warns_once_per_tracker_when_lsof_is_missing() {
    let (subscriber, events) = LogCapture::install();
    let _guard = tracing::subscriber::set_default(subscriber);
    let dir = tempfile::tempdir().unwrap();
    let file = path_of(&dir, "t.output");
    File::create(&file).unwrap();
    let processes = OsProcesses::new(ResolvedPath::from_value(dir.path().to_str().unwrap()));
    for _ in 0..3 {
        assert_eq!(
            file_writers(&processes, &file).await,
            Err(LsofError::NotInstalled)
        );
    }
    assert_eq!(
        LogCapture::events_with_reason(&events),
        vec![(tracing::Level::WARN, "lsof_missing".to_string())]
    );
}

#[tokio::test]
async fn one_file_failing_a_run_leaves_the_other_answers_intact() {
    let dir = tempfile::tempdir().unwrap();
    let files = ["good", "vanished"].map(|name| path_of(&dir, name));
    let [good, vanished] = files.clone();
    let inode = File::create(&good).unwrap().metadata().unwrap().ino();
    File::create(&vanished).unwrap();
    let script = format!(
        "#!/bin/sh\ncase \"$*\" in\n  *vanished*) echo 'status error' >&2; exit 1 ;;\nesac\n\
         printf 'p12\\nf1\\naw\\ni{inode}\\n'\n"
    );
    let lsof = dir.path().join("lsof");
    mainframe_runtime::test_support::write_shell_script(&lsof, &script).unwrap();
    let path = ResolvedPath::from_value(format!("{}:/usr/bin:/bin", dir.path().display()));

    let answer = writers(&path, files.to_vec()).await;
    assert_eq!(answer, Ok(Writers::from([(good, vec![12])])));
    let alone = writers(&path, vec![vanished]).await;
    assert_eq!(alone, Err(LsofError::Exited(1)));
}
