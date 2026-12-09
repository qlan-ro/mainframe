use super::*;

const BUNDLED: &str = "/mainframe/bundled/bin:/usr/bin";
const ORIG: &str = "/usr/bin:/usr/local/bin";
const RESOLVED: &str = "/opt/homebrew/bin:/usr/bin";

type PathCase = (
    &'static str,
    &'static [(&'static str, &'static str)],
    Option<&'static str>,
    &'static str,
);
const WITH_ORIG: &[(&str, &str)] = &[("PATH", BUNDLED), ("MAINFRAME_ORIG_PATH", ORIG)];
const PATH_CASES: [PathCase; 4] = [
    (
        "orig path replaces the bundled prefix",
        WITH_ORIG,
        None,
        ORIG,
    ),
    (
        "orig path wins over a resolved path",
        WITH_ORIG,
        Some(RESOLVED),
        ORIG,
    ),
    (
        "resolved path when orig is absent",
        &[("PATH", BUNDLED)],
        Some(RESOLVED),
        RESOLVED,
    ),
    (
        "daemon path when nothing else",
        &[("PATH", ORIG)],
        None,
        ORIG,
    ),
];

#[test]
fn launch_env_gets_the_user_path_and_drops_daemon_only_vars() {
    for (name, source, resolved, path) in PATH_CASES {
        let env = compose_launch_env(env_source(source), resolved);
        assert_eq!(env.get("PATH").map(String::as_str), Some(path), "{name}");
        assert_eq!(env.get("MAINFRAME_ORIG_PATH"), None, "{name}");
    }

    let env = compose_launch_env(
        env_source(&[
            ("HOME", "/home/u"),
            ("LC_ALL", "C"),
            ("LANG", "en_US.UTF-8"),
            ("ELECTRON_RUN_AS_NODE", "1"),
            ("NPM_TOKEN", "x"),
        ]),
        None,
    );
    let mut forwarded: Vec<_> = env.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
    forwarded.sort_unstable();
    assert_eq!(
        forwarded,
        [
            ("HOME", "/home/u"),
            ("LANG", "en_US.UTF-8"),
            ("LC_ALL", "C")
        ]
    );
}
