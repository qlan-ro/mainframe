use std::path::Path;

use super::*;

#[test]
fn managed_root_stays_outside_the_data_directory() {
    let home = Path::new("/Users/j");
    let cases = [
        (
            "default",
            "/Users/j/.mainframe",
            "/Users/j/Mainframe/Projects",
        ),
        (
            "isolated",
            "/tmp/iso/.mainframe",
            "/tmp/iso/.mainframe-projects",
        ),
        (
            "custom",
            "/Users/j/Mainframe",
            "/Users/j/Mainframe-projects",
        ),
    ];
    for (label, data_dir, expected) in cases {
        let root = managed_root(Path::new(data_dir), Some(home));
        assert_eq!(root, Path::new(expected), "{label}");
        assert!(!root.starts_with(data_dir), "{label}");
    }
}

#[test]
fn managed_dir_name_is_a_readable_slug_plus_the_id() {
    let cases = [
        ("plain", "Northwind", "northwind-ID"),
        ("punctuation", "  Q4 / Launch!! ", "q4-launch-ID"),
        ("no ascii", "日本", "project-ID"),
    ];
    for (label, name, expected) in cases {
        assert_eq!(managed_dir_name(name, "ID"), expected, "{label}");
    }
}

#[tokio::test]
async fn folders_must_be_distinct_existing_absolute_directories() {
    let dir = tempfile::tempdir().unwrap();
    let base = dir.path().to_string_lossy().into_owned();
    let file = dir.path().join("note.txt");
    std::fs::write(&file, "x").unwrap();
    let file = file.to_string_lossy().into_owned();

    let ok = validate_folders(vec![format!("{base}//"), "/".into()]).await;
    assert_eq!(ok.unwrap(), vec![base.clone(), "/".to_string()]);

    let rejected = [
        ("relative", vec!["work".to_string()]),
        ("parent segment", vec![format!("{base}/../x")]),
        ("missing", vec![format!("{base}/missing")]),
        ("file", vec![file]),
        ("duplicate", vec![base.clone(), format!("{base}/")]),
        ("too many", vec![base.clone(); 65]),
    ];
    for (label, folders) in rejected {
        assert!(validate_folders(folders).await.is_err(), "{label}");
    }
}
