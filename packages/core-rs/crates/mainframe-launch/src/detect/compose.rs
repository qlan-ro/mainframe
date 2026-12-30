use std::path::Path;

use mainframe_types::launch::{LaunchConfiguration, LaunchSource};

/// In the order Docker Compose looks for them.
const FILES: [&str; 4] = [
    "compose.yaml",
    "compose.yml",
    "docker-compose.yml",
    "docker-compose.yaml",
];

pub(super) async fn read(root: &Path) -> Vec<LaunchConfiguration> {
    for file in FILES {
        if let Ok(raw) = tokio::fs::read_to_string(root.join(file)).await {
            let services = services(&raw).into_iter();
            return services.map(|service| launch(file, service)).collect();
        }
    }
    Vec::new()
}

fn launch(file: &str, service: String) -> LaunchConfiguration {
    // Without `-f`, which would leave out the project's override file.
    let args = ["compose", "up", &service].map(str::to_owned);
    let source = LaunchSource {
        file: file.to_owned(),
        title: service.clone(),
        folder: None,
        start: true,
    };
    super::launch("docker", args.to_vec(), source)
}

/// The keys one level under the top-level `services:`. Only block style, which
/// compose files are written in: a flow map (`services: {…}`) lists nothing.
fn services(raw: &str) -> Vec<String> {
    let mut names = Vec::new();
    let mut level = None;
    let lines = raw.lines().filter(|line| {
        let text = line.trim_start();
        !text.is_empty() && !text.starts_with('#')
    });
    for line in lines
        .skip_while(|line| key(line) != Some("services"))
        .skip(1)
    {
        let indent = line.len() - line.trim_start().len();
        if indent == 0 {
            break;
        }
        if indent == *level.get_or_insert(indent)
            && let Some(name) = key(line.trim_start())
        {
            names.push(name.to_owned());
        }
    }
    names
}

/// The key of a line that starts with one, in a form a shell-free command can name.
fn key(line: &str) -> Option<&str> {
    let (key, rest) = line.split_once(':')?;
    let key = key.trim_matches(['"', '\'']);
    let named = !key.is_empty()
        && !key.starts_with('-')
        && key
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'));
    (named && (rest.is_empty() || rest.starts_with([' ', '\t']))).then_some(key)
}
