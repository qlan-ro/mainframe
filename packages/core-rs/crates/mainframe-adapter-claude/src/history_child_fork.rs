use super::*;

#[derive(Clone, Default)]
pub(super) enum Fork {
    #[default]
    Ordinary,
    Resolved(String),
    Pending {
        parents: Vec<(String, Option<Stamp>)>,
        nested: HashMap<String, Option<Stamp>>,
    },
}

fn child_paths(files: &DiscoveredFiles) -> HashMap<&str, &str> {
    files
        .subagent_files
        .iter()
        .filter_map(|path| Some((agent_id(path)?, path.as_str())))
        .collect()
}

impl Fork {
    pub(super) fn resolve(files: Option<&DiscoveredFiles>, path: &str) -> Self {
        let (Some(files), Some(agent)) = (files, agent_id(path)) else {
            return Self::Ordinary;
        };
        let root = parent_agents(files);
        if let Some(call) = root.agents.get(agent) {
            return Self::Resolved(call.clone());
        }

        // A nested fork's receipt lives in the transcript of the agent that launched it.
        let paths = child_paths(files);
        let mut pending: Vec<_> = root.agents.keys().cloned().collect();
        let mut nested = HashMap::new();
        while let Some(id) = pending.pop() {
            if nested.contains_key(&id) {
                continue;
            }
            let source = paths.get(id.as_str());
            nested.insert(
                id,
                source.and_then(|path| Stamp::read(Path::new(path)).ok()),
            );
            if let Some(source) = source {
                let mut agents = HashMap::new();
                scan_agents(source, &mut agents);
                if let Some(call) = agents.remove(agent) {
                    return Self::Resolved(call);
                }
                pending.extend(agents.into_keys());
            }
        }
        Self::Pending {
            parents: root.stamps.clone(),
            nested,
        }
    }

    pub(super) fn current(&self, files: Option<&DiscoveredFiles>) -> bool {
        let Self::Pending { parents, nested } = self else {
            return true;
        };
        let Some(files) = files else {
            return false;
        };
        let paths = child_paths(files);
        *parents == parent_stamps(files)
            && nested.iter().all(|(id, stamp)| {
                paths
                    .get(id.as_str())
                    .and_then(|path| Stamp::read(Path::new(path)).ok())
                    == *stamp
            })
    }

    pub(super) fn launch(&self) -> Option<&str> {
        match self {
            Self::Resolved(call) => Some(call),
            _ => None,
        }
    }
}
