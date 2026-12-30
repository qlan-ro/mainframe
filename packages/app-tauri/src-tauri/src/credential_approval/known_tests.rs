use super::*;
use crate::personal_worker::random_hex;

struct Folder(PathBuf);

impl Folder {
    fn new() -> Self {
        Self(std::env::temp_dir().join(format!("mf-test-known-{}", random_hex(6))))
    }

    /// As after a restart: nothing but the file is left.
    fn known(&self) -> KnownWorkers {
        KnownWorkers::beside(&self.0.join("remote-daemons.json"))
    }

    fn confirm(&self, entry: &str, worker_id: &str) -> Result<(), Failure> {
        self.confirm_at(entry, &format!("https://{entry}.example.com"), worker_id)
    }

    fn confirm_at(&self, entry: &str, address: &str, worker_id: &str) -> Result<(), Failure> {
        self.known().confirm(entry, Some(address), worker_id)
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

const REFUSED: Result<(), Failure> = Err(Failure::OtherWorker);

#[test]
fn an_id_stays_with_its_entry_across_restarts() {
    let on = Folder::new();
    assert_eq!(on.confirm("studio", "id-studio"), Ok(()));
    assert_eq!(on.confirm("studio", "id-studio"), Ok(()));
    assert_eq!(on.confirm("studio", "id-new"), REFUSED, "changed");
    assert_eq!(on.confirm("laptop", "id-studio"), REFUSED, "taken");

    assert_eq!(on.known().confirm(LOCAL, None, "id-mac"), Ok(()));
    assert_eq!(on.confirm("laptop", "id-mac"), REFUSED, "this Mac's");
    assert_eq!(on.known().confirm(LOCAL, None, "id-reset"), Ok(()));
    assert_eq!(
        on.confirm("laptop", "id-mac"),
        REFUSED,
        "this Mac's old one"
    );

    std::fs::write(on.0.join(FILE), "not JSON").unwrap();
    assert_eq!(on.confirm("tower", "id-tower"), Err(Failure::Records));
}

#[test]
fn an_id_given_before_pairing_again_stays_taken() {
    let on = Folder::new();
    on.confirm("studio", "id-studio").unwrap();
    on.known().paired("studio").unwrap();
    assert_eq!(on.confirm("studio", "id-new"), Ok(()));
    assert_eq!(on.confirm("studio", "id-newer"), REFUSED, "only once");
    assert_eq!(on.confirm("studio", "id-studio"), REFUSED, "not paired");
    assert_eq!(on.confirm("laptop", "id-studio"), REFUSED, "retired");

    on.known().paired("studio").unwrap();
    assert_eq!(on.confirm("studio", "id-studio"), Ok(()), "its own again");
    assert_eq!(on.confirm("laptop", "id-new"), REFUSED, "retired in turn");
}

#[test]
fn the_ids_of_a_removed_entry_are_only_for_its_address() {
    let on = Folder::new();
    let studio = "https://studio.example.com";
    on.confirm_at("first", studio, "id-old").unwrap();
    on.known().paired("first").unwrap();
    on.confirm_at("first", studio, "id-studio").unwrap();
    assert_eq!(on.confirm_at("second", studio, "id-studio"), REFUSED);

    on.known().removed("first").unwrap();
    for id in ["id-old", "id-studio"] {
        assert_eq!(on.confirm("laptop", id), REFUSED, "{id}");
        assert_eq!(on.confirm_at("ssh", "ssh:studio.example.com", id), REFUSED);
        assert_eq!(on.known().confirm("nowhere", None, id), REFUSED);
    }
    assert_eq!(on.confirm_at("second", studio, "id-studio"), Ok(()));
    assert_eq!(
        on.confirm_at("third", studio, "id-studio"),
        REFUSED,
        "taken"
    );
}
