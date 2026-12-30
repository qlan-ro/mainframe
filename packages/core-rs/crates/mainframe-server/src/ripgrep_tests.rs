//! Exercises the real `ignore`/`grep-searcher` walk against tempdir fixtures —
//! no shelled-out `rg`, no mocked filesystem.

use super::*;

fn tree(files: &[(&str, &str)]) -> tempfile::TempDir {
    let dir = tempfile::tempdir().unwrap();
    for (path, content) in files {
        let path = dir.path().join(path);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, content).unwrap();
    }
    dir
}

async fn search(dir: &tempfile::TempDir, query: &str, opts: RipgrepOptions) -> Vec<String> {
    let hits = search_with_ripgrep(dir.path().to_str().unwrap(), query, &opts).await;
    let mut hits: Vec<_> = hits
        .iter()
        .map(|hit| format!("{}:{}:{}:{}", hit.file, hit.line, hit.column, hit.text))
        .collect();
    hits.sort();
    hits
}

#[tokio::test]
async fn a_search_reports_position_ignores_case_and_respects_gitignore_on_request() {
    let dir = tree(&[
        (".gitignore", "ignored.txt\n"),
        ("a.txt", "foo\nbar\nhello WORLD\n"),
        ("ignored.txt", "world\n"),
    ]);
    let visible = "a.txt:3:7:hello WORLD";
    assert_eq!(search(&dir, "world", Default::default()).await, [visible]);
    let everything = RipgrepOptions {
        include_ignored: true,
        ..Default::default()
    };
    assert_eq!(
        search(&dir, "world", everything).await,
        [visible, "ignored.txt:1:1:world"]
    );
}

#[tokio::test]
async fn hits_are_capped_per_search_and_per_file_after_skipping_minified_files() {
    let many = "a[b\n".repeat(60);
    let dir = tree(&[
        ("app.vendor.min.js", "a[b"),
        ("1.txt", &many),
        ("2.txt", &many),
    ]);
    for (max_results, expected) in [(1, 1), (1000, 100)] {
        let opts = RipgrepOptions {
            max_results: Some(max_results),
            ..Default::default()
        };
        let hits = search(&dir, "a[b", opts).await;
        assert_eq!(hits.len(), expected, "max_results {max_results}");
        assert!(hits.iter().all(|hit| hit.contains(".txt:")), "{hits:?}");
    }
}

#[tokio::test]
async fn a_listing_applies_the_requested_ignore_rules() {
    let dir = tree(&[
        (".gitignore", "ignored.txt\nnode_modules\n"),
        (".env", "x"),
        ("ignored.txt", "x"),
        ("visible.txt", "x"),
        ("node_modules/dep.js", "x"),
    ]);
    let everything = ListFilesOptions {
        include_ignored: true,
        ..Default::default()
    };
    let builtin_only = ListFilesOptions {
        use_builtin_ignore_only: true,
        ..Default::default()
    };
    let project = [".env", ".gitignore", "ignored.txt", "visible.txt"];
    let dependency = ["node_modules/dep.js"];
    for (opts, mut expected) in [
        (ListFilesOptions::default(), vec!["visible.txt"]),
        (everything, [&project[..], &dependency].concat()),
        (builtin_only, project.to_vec()),
    ] {
        let files = list_files_with_ripgrep(dir.path().to_str().unwrap(), &opts).await;
        let mut files = files.to_vec();
        files.sort();
        expected.sort();
        assert_eq!(files, expected, "{opts:?}");
    }
}

#[tokio::test]
async fn a_search_does_not_enter_mainframes_own_folder() {
    let dir = tree(&[(".mainframe/config.json", "word"), ("notes.txt", "word")]);
    let everything = |own_files| RipgrepOptions {
        include_ignored: true,
        own_files,
        ..Default::default()
    };
    let found = search(&dir, "word", everything(OwnFiles::default())).await;
    assert_eq!(found.len(), 2);
    let own = OwnFiles::new([dir.path().join(".mainframe")]);
    let found = search(&dir, "word", everything(own)).await;
    assert_eq!(found, ["notes.txt:1:1:word"]);
}
