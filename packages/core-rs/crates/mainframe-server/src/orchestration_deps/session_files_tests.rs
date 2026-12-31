use std::fs;

use mainframe_types::chat::{NO_PROJECT_ID, NewChat};

use super::*;
use crate::ctx::AppCtx;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\nbefore";
const WEBP: &[u8] = b"RIFF\0\0\0\0WEBPafter";

struct Setup {
    ctx: Arc<AppCtx>,
    files: StoredSessionFiles,
    project: tempfile::TempDir,
    request: PictureRequest,
}

/// A session at work in a project folder that holds two pictures and two files that are none.
async fn setup() -> Setup {
    let ctx = AppCtx::test_ctx();
    let project = tempfile::tempdir().unwrap();
    let shots = project.path().join("shots");
    fs::create_dir(&shots).unwrap();
    fs::write(shots.join("before.png"), PNG).unwrap();
    fs::write(shots.join("after.png"), WEBP).unwrap();
    fs::write(shots.join("notes.png"), "not a picture").unwrap();
    let huge = fs::File::create(shots.join("huge.png")).unwrap();
    huge.set_len(MAX_PICTURE_BYTES + 1).unwrap();
    let path = project.path().to_string_lossy().into_owned();
    let (project_id, session) = ctx
        .core
        .db
        .call(move |db| {
            let project = db.projects.create(&path, None)?;
            let chat = db.chats.create(&NewChat {
                project_id: project.id.clone(),
                adapter_id: "claude".into(),
                ..Default::default()
            })?;
            Ok((project.id, chat.id))
        })
        .await
        .unwrap();
    let files = StoredSessionFiles::new(
        ctx.core.db.clone(),
        ctx.core.own_files.clone(),
        ctx.services.attachments.clone(),
    );
    let request = PictureRequest {
        chat_id: "coordinator".into(),
        source_project_id: project_id,
        source_chat_id: session,
        paths: vec!["shots/before.png".into(), "shots/after.png".into()],
    };
    Setup {
        ctx,
        files,
        project,
        request,
    }
}

#[tokio::test]
async fn kept_pictures_outlive_the_folder_they_came_from() {
    let Setup {
        ctx,
        files,
        project,
        request,
    } = setup().await;
    let ids = files.keep_pictures(request).await.unwrap();
    project.close().unwrap();

    let store = &ctx.services.attachments;
    let mut kept = Vec::new();
    for id in &ids {
        // Nobody can take it for a file that left the message box.
        store.remove_unsent("coordinator", id).await.unwrap();
        let picture = store.get("coordinator", id).await.unwrap();
        kept.push((picture.media_type, STANDARD.decode(picture.data).unwrap()));
    }
    assert_eq!(
        kept,
        [
            ("image/png".to_owned(), PNG.to_vec()),
            ("image/webp".to_owned(), WEBP.to_vec())
        ]
    );
}

#[tokio::test]
async fn only_pictures_from_the_sessions_own_folder_are_kept() {
    let Setup {
        ctx,
        files,
        project,
        request,
    } = setup().await;
    let elsewhere = tempfile::tempdir().unwrap();
    let outside = elsewhere.path().join("private.png");
    fs::write(&outside, PNG).unwrap();
    std::os::unix::fs::symlink(&outside, project.path().join("link.png")).unwrap();
    let outside = outside.to_string_lossy().into_owned();
    for refused in [
        outside.as_str(),
        "link.png",
        "../private.png",
        "shots",
        "shots/notes.png",
        "shots/huge.png",
        "shots/missing.png",
        "https://example.com/before.png",
    ] {
        let paths = vec!["shots/before.png".into(), refused.into()];
        let answer = files
            .keep_pictures(PictureRequest {
                paths,
                ..request.clone()
            })
            .await;
        let Err(PortError::Public(error)) = answer else {
            panic!("{refused} was not refused: {answer:?}");
        };
        assert!(error.message.starts_with(refused), "{}", error.message);
    }
    assert!(
        ctx.services
            .attachments
            .list("coordinator")
            .await
            .is_empty()
    );
}

#[tokio::test]
async fn the_personal_assistant_shows_files_of_its_own_chat() {
    let Setup {
        ctx,
        files,
        project,
        request,
    } = setup().await;
    let scratch = project.path().to_string_lossy().into_owned();
    let folder = scratch.clone();
    let made = ctx.core.db.call(move |db| {
        db.chats.create(&NewChat {
            project_id: NO_PROJECT_ID.into(),
            adapter_id: "claude".into(),
            scratch_path: Some(scratch),
            ..Default::default()
        })
    });
    let home = made.await.unwrap().id;
    let shown = files.folder(NO_PROJECT_ID.into(), home.clone()).await;
    assert_eq!(shown.unwrap(), folder);

    let own = PictureRequest {
        chat_id: home.clone(),
        source_project_id: NO_PROJECT_ID.into(),
        source_chat_id: home.clone(),
        ..request
    };
    assert_eq!(files.keep_pictures(own).await.unwrap().len(), 2);

    project.close().unwrap();
    let gone = files.folder(NO_PROJECT_ID.into(), home).await;
    assert!(matches!(gone, Err(PortError::Public(_))), "{gone:?}");
}
