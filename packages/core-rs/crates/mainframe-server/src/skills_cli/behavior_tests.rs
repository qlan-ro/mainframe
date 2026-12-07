use super::*;

struct UnexpectedRunner;

impl SkillsCliRunner for UnexpectedRunner {
    fn run(&self, _: CommandSpec, _: u64) -> BoxFuture<'_, CliOutcome> {
        panic!("a busy install must not start the CLI");
    }
}

#[tokio::test]
async fn global_install_is_busy_across_projects() {
    let _held = locks::acquire_scope("first", Scope::Global).unwrap();
    let result = install(
        &UnexpectedRunner,
        &ResolvedPath::from_value(String::new()),
        InstallRequest {
            project_id: "second",
            project_path: "/unused",
            source: "owner/repo",
            skills: &["skill".into()],
            scope: Scope::Global,
            adapter_id: None,
        },
    )
    .await;
    assert!(matches!(result, Err(SkillsCliError::Busy)));
}

#[test]
fn rejects_invalid_and_oversized_manifest_output() {
    assert!(matches!(
        manifest::parse_entries("{", Scope::Project),
        Err(manifest::DecodeError::Json(_))
    ));
    let mut stdout = String::from("[]");
    stdout.extend(std::iter::repeat_n(' ', 256 * 1024));
    let outcome = CliOutcome {
        started: true,
        timed_out: false,
        exit_code: Some(0),
        stdout,
        stderr: String::new(),
    };
    assert!(matches!(
        run::map_outcome(outcome, true),
        Err(SkillsCliError::ManifestDecode(
            manifest::DecodeError::Truncated
        ))
    ));
}
