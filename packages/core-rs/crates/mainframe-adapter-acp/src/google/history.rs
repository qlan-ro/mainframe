use std::path::{Path, PathBuf};

pub(crate) async fn sources(home: &Path, id: &str) -> Vec<PathBuf> {
    let parts = id.split('-').map(str::len);
    if !parts.eq([8, 4, 4, 4, 12]) || !id.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-') {
        return Vec::new();
    }
    let db = home
        .join(".gemini/antigravity-cli/conversations")
        .join(format!("{id}.db"));
    let Ok(meta) = tokio::fs::symlink_metadata(&db).await else {
        return Vec::new();
    };
    if !meta.is_file() || meta.len() == 0 {
        return Vec::new();
    }
    // An uncheckpointed transaction can change the conversation without touching the main file.
    let mut files = vec![db.clone()];
    for suffix in ["db-wal", "db-journal"] {
        let path = db.with_extension(suffix);
        match tokio::fs::symlink_metadata(&path).await {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Ok(meta) if meta.is_file() && suffix == "db-wal" => files.push(path),
            _ => return Vec::new(),
        }
    }
    files
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[tokio::test]
    async fn a_google_conversation_tracks_pending_sqlite_writes_and_refuses_ambiguous_sources() {
        let home = tempfile::tempdir().unwrap();
        let dir = home.path().join(".gemini/antigravity-cli/conversations");
        fs::create_dir_all(&dir).unwrap();
        let id = "11b9be0f-137b-45d0-b301-bc2aca3ac29e";
        let db = dir.join(format!("{id}.db"));
        assert!(sources(home.path(), id).await.is_empty());
        fs::write(&db, b"SQLite format 3\0").unwrap();
        assert_eq!(sources(home.path(), id).await, std::slice::from_ref(&db));
        let wal = db.with_extension("db-wal");
        fs::write(&wal, b"uncheckpointed").unwrap();
        assert_eq!(sources(home.path(), id).await, [db.clone(), wal]);
        fs::write(db.with_extension("db-journal"), b"pending").unwrap();
        assert!(sources(home.path(), id).await.is_empty());
        assert!(sources(home.path(), "../other").await.is_empty());
    }
}
