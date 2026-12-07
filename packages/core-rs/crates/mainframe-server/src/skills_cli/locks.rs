use std::sync::OnceLock;

use dashmap::DashSet;

use super::Scope;

#[derive(Clone, Hash, PartialEq, Eq)]
enum Key {
    Global,
    Project(String),
}

fn in_flight() -> &'static DashSet<Key> {
    static IN_FLIGHT: OnceLock<DashSet<Key>> = OnceLock::new();
    IN_FLIGHT.get_or_init(DashSet::new)
}

pub struct Guard(Key);

impl Drop for Guard {
    fn drop(&mut self) {
        in_flight().remove(&self.0);
    }
}

pub fn acquire(project_id: &str) -> Option<Guard> {
    acquire_scope(project_id, Scope::Project)
}

pub(super) fn acquire_scope(project_id: &str, scope: Scope) -> Option<Guard> {
    let key = match scope {
        Scope::Global => Key::Global,
        Scope::Project => Key::Project(project_id.to_owned()),
    };
    in_flight().insert(key.clone()).then(|| Guard(key))
}
