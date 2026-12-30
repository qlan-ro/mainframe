//! Whether a read from the end of a transcript can trust what it found.
//!
//! A tail read sees only the records after where it began. A message's prompt
//! group, or the launch a notification's end names, can lie before that, and
//! then the full read stamps the message differently. Either case declines the
//! tail read, so the caller reads the whole file.

use std::collections::{HashMap, HashSet};

use super::PromptGroups;

impl PromptGroups {
    /// Whether a message tracked at index `from` or later has an ancestor
    /// chain that names a record this read never saw. Read from the end of a
    /// file, such a chain may reach its prompt before where the read began, so
    /// the group the full read finds cannot be told.
    pub(crate) fn chains_leave_records(&self, from: usize) -> bool {
        self.tracked
            .iter()
            .filter(|(index, _)| *index >= from)
            .any(|(_, uuid)| {
                let mut visited: HashSet<&str> = HashSet::new();
                let mut cursor = Some(uuid.as_str());
                while let Some(current) = cursor {
                    let Some(record) = self.records.get(current) else {
                        return true;
                    };
                    if record.prompt.is_some() || !visited.insert(current) {
                        return false;
                    }
                    cursor = record.parent.as_deref();
                }
                false
            })
    }

    /// Whether a message tracked at index `from` or later carries a
    /// notification's end whose launch this read never saw. The wake prompt
    /// can sit in the read while its launch lies before it: the end would lose
    /// its call (a task id only) or its kind and label, which the full read
    /// finds.
    pub(crate) fn ends_leave_launches(&self, from: usize) -> bool {
        let mut memo = HashMap::new();
        self.tracked
            .iter()
            .filter(|(index, _)| *index >= from)
            .any(|(_, uuid)| {
                let (Some(group), ended) = self.resolve(uuid, &mut memo) else {
                    return false;
                };
                group
                    .ends
                    .iter()
                    .chain(&ended)
                    .any(|end| !self.launches.knows(end))
            })
    }
}
