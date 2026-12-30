//! What a project without a `launch.json` can already start: the scripts of its
//! `package.json` files and the services of its compose file. Reading them
//! starts nothing.

mod compose;
mod scripts;

use std::path::Path;

use mainframe_types::launch::{LaunchConfiguration, LaunchSource};

/// The launches of `root`, in the order to list them.
pub async fn detect_launches(root: &Path) -> Vec<LaunchConfiguration> {
    let mut found = scripts::read(root).await;
    found.extend(compose::read(root).await);
    found
}

fn launch(command: &str, args: Vec<String>, source: LaunchSource) -> LaunchConfiguration {
    let place = match (&source.folder, source.file.as_str()) {
        (Some(folder), _) => Some(folder.as_str()),
        (None, "package.json") => None,
        (None, file) => Some(file),
    };
    let name = match place {
        Some(place) => format!("{} {place}", source.title),
        None => source.title.clone(),
    };
    LaunchConfiguration {
        name,
        runtime_executable: command.to_owned(),
        runtime_args: args,
        port: None,
        url: None,
        preview: None,
        env: None,
        source: Some(source),
    }
}

#[cfg(test)]
mod tests;
