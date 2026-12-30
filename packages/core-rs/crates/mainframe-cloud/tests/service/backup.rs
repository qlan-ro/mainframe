use super::Service;
use std::{
    fs::File,
    time::{Duration, SystemTime},
};

#[test]
fn a_daily_backup_removes_only_abandoned_partial_files() {
    let service = Service::new();
    drop(mainframe_cloud::CloudStore::open(&service.database()).unwrap());
    let backups = service.dir.path().join("backups");
    std::fs::create_dir(&backups).unwrap();
    let day = Duration::from_secs(86_400);
    for (name, age) in [
        ("cloud-1.db.partial", day),
        ("cloud-2.db.partial", Duration::ZERO),
        ("other.db.partial", day),
    ] {
        let file = File::create(backups.join(name)).unwrap();
        file.set_modified(SystemTime::now() - age).unwrap();
    }
    let (success, log) = service.output(&["backup", "--keep", "1"]);
    assert!(success, "{log}");
    assert!(!backups.join("cloud-1.db.partial").exists());
    assert!(backups.join("cloud-2.db.partial").exists());
    assert!(backups.join("other.db.partial").exists());
    assert_eq!(std::fs::read_dir(&backups).unwrap().count(), 3);
}
