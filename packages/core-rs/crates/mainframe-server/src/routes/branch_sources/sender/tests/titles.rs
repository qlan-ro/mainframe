use super::*;

/// The titles Cloud was sent, in order.
fn titles(stub: &Stub) -> Vec<String> {
    let actions = stub.actions().into_iter();
    actions.filter(|a| a.starts_with("title")).collect()
}

fn polls(stub: &Stub) -> usize {
    stub.actions().iter().filter(|a| *a == "pending").count()
}

async fn two_more_polls(stub: &Stub) {
    let before = polls(stub);
    until("two more polls", || polls(stub) >= before + 2).await;
}

impl Worker {
    fn rename(&self, title: &str) {
        let manager = &self.ctx.chat.chat_manager;
        manager.rename_chat(&self.chat, title).unwrap();
    }

    async fn saved(&self) -> Source {
        let read = |db: &mainframe_db::DatabaseManager| branch_sources::list(db.connection());
        self.ctx.core.db.call(read).await.unwrap().remove(0)
    }
}

#[tokio::test]
async fn cloud_gets_the_title_once_there_is_one_and_each_rename_once() {
    let stub = Arc::new(Stub {
        outages: AtomicUsize::new(1),
        ..Default::default()
    });
    let cloud = cloud(Arc::clone(&stub)).await;
    let w = Worker::start(reviewed()).await;
    w.rename("Hello");
    let mut source = w.share(&cloud.endpoint, None).await;
    source.title = String::new();
    let task = sharing(&w, cloud.clone(), source);
    two_more_polls(&stub).await;
    assert!(titles(&stub).is_empty(), "the first message is no title");

    w.rename("Launch copy");
    until("the title after an outage", || titles(&stub).len() == 2).await;
    assert_eq!(titles(&stub), ["title Launch copy"; 2]);
    w.rename("Launch plan");
    until("the rename", || titles(&stub).len() == 3).await;
    two_more_polls(&stub).await;
    assert_eq!(titles(&stub)[2..], ["title Launch plan"]);
    task.abort();

    let restarted = sharing(&w, cloud, w.saved().await);
    two_more_polls(&stub).await;
    assert_eq!(titles(&stub).len(), 3, "a restart sends nothing new");
    restarted.abort();
}

#[tokio::test]
async fn a_viewer_reads_the_new_title_after_a_rename() {
    let w = Worker::start(reviewed()).await;
    w.rename("Launch copy");
    let source = w.share("https://cloud.example", None).await;
    let mut seen = None;
    let mut read = async || match inspect(&w.ctx, &source, &mut seen, false).await {
        Health::Live(frame) => frame.map(|frame| frame.title),
        _ => panic!("the share ended"),
    };
    assert_eq!(read().await.as_deref(), Some("Launch copy"));
    w.rename("Launch plan");
    assert_eq!(read().await.as_deref(), Some("Launch plan"));
}
