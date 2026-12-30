use super::*;
use crate::routes::computer::tests::Daemon;

#[tokio::test]
async fn moving_a_session_ends_its_computer_grant() {
    let pair = Pair::start().await;
    let daemon = Daemon::start(pair.source.ctx.clone()).await;
    daemon.approve_for(&pair.id, "session").await;
    pair.stage().await;
    let commit = format!("POST {}/commit", pair.origin);
    let body = json!({"check":pair.check,"link":pair.link()});
    pair.source.data(&commit, body).await;
    daemon.assert_released(&pair.id).await;
}
