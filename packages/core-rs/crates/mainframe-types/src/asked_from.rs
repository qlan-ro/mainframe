//! Where a question to a bot without a project comes from.

/// The chat a bot without a project answers. The bot works in its own folder,
/// so it is told where that chat works.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct AskedFrom {
    pub project: Option<String>,
    pub folder: Option<String>,
}

impl AskedFrom {
    pub(crate) fn describe(&self) -> String {
        let project = self
            .project
            .as_ref()
            .map(|name| format!("The project {name}."));
        let folder = self.folder.as_ref().map(|path| {
            format!(
                "That chat works in {path}. You work in a folder of your own, so open its files \
                 by their full path."
            )
        });
        project
            .into_iter()
            .chain(folder)
            .collect::<Vec<_>>()
            .join(" ")
    }
}
