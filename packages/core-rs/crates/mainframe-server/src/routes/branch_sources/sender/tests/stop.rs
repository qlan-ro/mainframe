use super::*;

#[tokio::test]
async fn local_stop_prevents_publishing_even_when_cloud_cannot_end_the_share() {
    use axum::extract::{Path, State};
    let stub = Arc::new(Stub {
        outages: AtomicUsize::new(1),
        ..Default::default()
    });
    let cloud = cloud(stub.clone()).await;
    let w = Worker::start(reviewed()).await;
    let source = w.share(&cloud.endpoint, None).await;
    let stop = crate::routes::branch_sources::stop;
    stop(
        State(w.ctx.clone()),
        Path((w.project.clone(), source.source_id.clone())),
    )
    .await
    .unwrap();
    let task = sharing(&w, cloud, source);
    until("local stop", || !stub.actions().is_empty()).await;
    assert_eq!(stub.actions(), ["end"]);
    assert_eq!(w.rows().await, (0, 1));
    tokio::time::timeout(Duration::from_secs(5), task)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(w.rows().await, (0, 0));
}
