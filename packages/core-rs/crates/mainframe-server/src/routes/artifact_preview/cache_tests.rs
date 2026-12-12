use super::*;
use mainframe_adapter_claude::artifact_client::{ArtifactFile, SavedFile};

fn listing(from_type: bool, paths: &[&str], size_bytes: u64) -> ArtifactListing {
    let file = |path: &&str| ArtifactFile {
        path: (*path).to_string(),
        size_bytes,
    };
    ArtifactListing {
        version: "1".to_string(),
        from_type,
        files: paths.iter().map(file).collect(),
    }
}

#[test]
fn only_the_files_that_make_an_artifact_viewable_download() {
    let design = [
        "SKILL.md",
        "index.html",
        "artifact-type/app.js",
        "artifact-type/dc-runtime.js",
        "project/README.md",
        "project/canvas.json",
        "project/Main.dc.html",
    ];
    let migrated = [
        "index.html",
        "artifact-type/app.js",
        "project/Chat redesign.html",
        "project/chat-app.jsx",
        "project/.design-canvas.state.json",
        "project/notes.md",
    ];
    let design_system = [
        "project/components/Alert/preview.html",
        "project/tokens.json",
    ];
    for (case, from_type, files, expected) in [
        (
            "a design: its project and the real runtime",
            true,
            &design[..],
            Some(vec![design[5], design[6], design[3]]),
        ),
        (
            "a migrated design: its pages and their code",
            true,
            &migrated,
            Some(vec![migrated[2], migrated[3], migrated[4]]),
        ),
        (
            "a design system: claude.ai only",
            true,
            &design_system,
            None,
        ),
        (
            "docs keep their content in the database",
            true,
            &["index.html", "SKILL.md", "artifact-type/app.js"],
            None,
        ),
        ("an untyped artifact", false, &[], Some(vec!["index.html"])),
        (
            "an untyped artifact with files",
            false,
            &["index.html", "app.js"],
            Some(vec!["index.html", "app.js"]),
        ),
    ] {
        let expected =
            expected.map(|paths| paths.into_iter().map(str::to_string).collect::<Vec<_>>());
        let chosen = files_to_download(&listing(from_type, files, 1));
        assert_eq!(chosen, expected, "{case}");
    }
    let oversized = listing(true, &["project/canvas.json"], MAX_ARTIFACT_BYTES + 1);
    assert_eq!(files_to_download(&oversized), None);
    let paths = ["project/A.html", "project/sub/B.html", "project/app.jsx"].map(str::to_string);
    assert_eq!(migrated_pages(&paths), vec!["project/A.html"]);
}

#[tokio::test]
async fn a_saved_file_is_copied_only_from_the_spool_to_a_path_inside_the_target() {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = std::fs::canonicalize(dir.path()).expect("canonical");
    let (spool, target) = (root.join("spool"), root.join("cache/target"));
    std::fs::create_dir(&spool).expect("mkdir");
    std::fs::write(spool.join("page.html"), "page").expect("write");
    std::fs::write(root.join("secret.html"), "secret").expect("write");

    for (path, source, copied) in [
        ("project/a.html", "spool/page.html", true),
        ("project/b.html", "secret.html", false),
        ("../escaped.html", "spool/page.html", false),
        ("project/../../escaped.html", "spool/page.html", false),
        ("/escaped.html", "spool/page.html", false),
        ("", "spool/page.html", false),
    ] {
        let saved = SavedArtifact {
            title: None,
            saved_dir: spool.clone(),
            files: vec![SavedFile {
                path: path.to_string(),
                saved_to: root.join(source),
            }],
        };
        let result = copy_saved(&saved, &target, &spool).await;
        assert_eq!(result.is_ok(), copied, "{source} to {path:?}");
        assert_eq!(target.join(path).is_file(), copied, "{source} to {path:?}");
    }
}

#[tokio::test]
async fn a_lost_download_race_keeps_the_winner_and_only_one_version_survives() {
    let dir = tempfile::tempdir().expect("tempdir");
    let (temp, slug) = (dir.path().join(".download"), dir.path().join("slug"));
    for folder in [&temp, &slug.join("old"), &slug.join("new")] {
        std::fs::create_dir_all(folder).expect("mkdir");
    }
    std::fs::write(slug.join("new/kept.html"), "winner").expect("write");
    std::fs::write(temp.join("other.html"), "loser").expect("write");

    let published = publish_version(&temp, &slug.join("new")).await;
    published.expect("published");
    prune_other_versions(&slug, "new").await;

    assert!(slug.join("new/kept.html").exists());
    assert!(!temp.exists());
    assert!(!slug.join("old").exists());
}
