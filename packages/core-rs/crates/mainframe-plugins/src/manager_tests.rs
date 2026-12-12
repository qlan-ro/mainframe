use std::sync::Mutex;

use mainframe_types::plugin::PluginCapability;

use super::*;
use crate::context::NotifyOptions;
use crate::test_support::{Events, FakeHostDb, event_sink, manifest};
use crate::todos;
use crate::todos_github::fake_github::{CREDENTIAL, FakeGitHub, repo};

fn manager(github: Option<Arc<FakeGitHub>>) -> (PluginManager, Events) {
    let (events, emit) = event_sink();
    let manager = PluginManager::new(PluginManagerDeps {
        host_db: Arc::new(FakeHostDb::default()),
        emit,
        github: github.map(|github| github as _),
    });
    (manager, events)
}

#[tokio::test]
async fn plugins_are_listed_with_their_panels_and_served_under_their_id() {
    let (manager, events) = manager(None);
    let dir = tempfile::tempdir().unwrap();
    let capabilities = [PluginCapability::Storage, PluginCapability::UiPanels];
    let todos = manager.load_builtin(
        manifest("todos", &capabilities),
        dir.path().to_path_buf(),
        todos::activate,
    );
    todos.await.unwrap();
    let noisy = manifest("noisy", &[PluginCapability::UiNotifications]);
    let notify = |ctx: Arc<PluginContext>| async move {
        let options = NotifyOptions {
            title: "t".into(),
            body: "b".into(),
            level: None,
        };
        ctx.ui.notify(options).await;
        Ok(Router::new())
    };
    manager
        .load_builtin(noisy, PathBuf::new(), notify)
        .await
        .unwrap();

    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let app = manager.router();
    tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
    let get = async |path: &str| {
        let response = reqwest::get(format!("{base}{path}")).await.unwrap();
        (
            response.status().as_u16(),
            response.json::<Value>().await.unwrap(),
        )
    };

    let (_, listing) = get("/").await;
    let listed = |id: &str| {
        let plugins = listing["plugins"].as_array().unwrap();
        plugins.iter().find(|plugin| plugin["id"] == id).unwrap()
    };
    let plugin = listed("todos");
    assert_eq!(plugin["panels"][0]["label"], "Tasks");
    assert_eq!(plugin["panels"][1]["label"], "Tasks Sidebar");
    assert_eq!(plugin["panel"], plugin["panels"][0]);
    assert_eq!(plugin["actions"][0]["id"], "quick-create");
    assert_eq!(
        listed("noisy")["panels"],
        json!([]),
        "a notification is no panel"
    );
    assert_eq!(
        get("/todos/todos?projectId=p1").await,
        (200, json!({ "todos": [] }))
    );
    assert_eq!(
        get("/nope").await,
        (404, json!({ "error": "Plugin not found" }))
    );

    let events = events.lock().unwrap().clone();
    let emitted = |fields: Value| {
        events.iter().any(|event| {
            let mut fields = fields.as_object().unwrap().iter();
            fields.all(|(key, value)| &event[key] == value)
        })
    };
    assert!(emitted(
        json!({ "type": "plugin.panel.registered", "pluginId": "todos", "label": "Tasks" })
    ));
    assert!(emitted(
        json!({ "type": "plugin.notification", "pluginId": "noisy", "title": "t" })
    ));
}

#[tokio::test]
async fn a_plugin_loads_once_and_unloads_through_its_callbacks() {
    let (manager, _) = manager(None);
    let log = Arc::new(Mutex::new(vec![]));
    for activation in ["first", "second"] {
        let log = Arc::clone(&log);
        let activate = |ctx: Arc<PluginContext>| async move {
            for step in 1..=2 {
                let log = Arc::clone(&log);
                ctx.on_unload(move || log.lock().unwrap().push(format!("{activation} {step}")));
            }
            Ok(Router::new())
        };
        let plugin = manifest("once", &[]);
        manager
            .load_builtin(plugin, PathBuf::new(), activate)
            .await
            .unwrap();
        assert_eq!(manager.loaded_ids(), ["once"]);
    }
    manager.unload_all();
    assert!(manager.loaded_ids().is_empty());
    assert_eq!(*log.lock().unwrap(), ["first 1", "first 2"]);
}

#[tokio::test]
async fn github_needs_the_capability_and_a_running_engine() {
    let outbound = [PluginCapability::HttpOutbound];
    let no_capability =
        "Plugin capability 'http:outbound' is required but not declared in manifest";
    let no_engine = "GitHub sync is unavailable: the automations engine did not start, so no credential store is available.";
    for (capabilities, engine, expected) in [
        (outbound.as_slice(), true, Ok("Issue")),
        (&[], true, Err(no_capability)),
        (&outbound, false, Err(no_engine)),
    ] {
        let github = Arc::new(FakeGitHub::default());
        let issue = json!({ "title": "Issue", "body": "", "state": "open", "labels": [] });
        github.put_issue(7, &issue);
        let (manager, _) = manager(engine.then(|| Arc::clone(&github)));
        let mut answer = None;
        let seen = &mut answer;
        let plugin = manifest("todos", capabilities);
        let loaded = manager.load_builtin(plugin, PathBuf::new(), |ctx| async move {
            *seen = Some(ctx.github.get_issue(&repo(), 7, CREDENTIAL).await);
            Ok(Router::new())
        });
        loaded.await.unwrap();

        let answer = answer
            .unwrap()
            .map(|issue| issue.title)
            .map_err(|error| error.to_string());
        assert_eq!(answer, expected.map(Into::into).map_err(Into::into));
        assert_eq!(
            github.take_calls().len(),
            usize::from(expected.is_ok()),
            "{expected:?}"
        );
    }
}
