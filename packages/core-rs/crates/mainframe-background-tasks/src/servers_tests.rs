use super::*;
use crate::process::fake::{FakeProcess, FakeProcesses};
use std::collections::HashMap;

#[test]
fn a_port_belongs_to_the_task_whose_shell_started_the_listener() {
    let processes = FakeProcesses::new([
        (10, FakeProcess::new()),
        (11, FakeProcess::new().child_of(10)),
        (12, FakeProcess::new().child_of(11)),
        (20, FakeProcess::new()),
    ]);
    let listeners = HashMap::from([(12, vec![24678, 4173]), (20, vec![80])]);
    let port = |writers: &[u32]| served_port(processes.as_ref(), &listeners, writers);
    assert_eq!(port(&[10]), Some(4173));
    assert_eq!(port(&[12]), Some(4173));
    assert_eq!(port(&[20]), Some(80));
    assert_eq!(port(&[13]), None);
}

#[test]
fn the_daemon_s_own_port_is_never_a_task_s() {
    let daemon = std::process::id();
    let processes = FakeProcesses::new([(daemon, FakeProcess::new())]);
    let listeners = HashMap::from([(daemon, vec![31415])]);
    assert_eq!(served_port(processes.as_ref(), &listeners, &[daemon]), None);
}

#[test]
fn a_test_run_or_a_build_is_told_from_a_server_by_its_command() {
    for (command, ends) in [
        ("pnpm test:e2e", true),
        ("npx playwright test --ui=false", true),
        ("cd web && ./gradlew test", true),
        ("pnpm preview --port 4173", false),
        ("node contest/latest.js", false),
        ("npx jest --watch", true),
        ("./venv/bin/pytest -x", true),
        ("cargo nextest run", true),
        ("npx mocha", true),
        ("bundle exec rspec", true),
        ("mvn verify", true),
        ("./gradlew :app:assembleDebug assemble", true),
        ("pnpm build > build.log 2>&1", true),
        ("cd e2e && pnpm dev", false),
        ("pnpm build && pnpm preview", false),
        ("NODE_ENV=test pnpm dev", false),
        ("node tests/fixtures/api.js", false),
        ("npx serve build", false),
    ] {
        assert_eq!(runs_tests_or_builds(command), ends, "{command}");
    }
}
