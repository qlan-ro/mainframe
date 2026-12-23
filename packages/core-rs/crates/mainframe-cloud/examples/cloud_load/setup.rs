use crate::{
    Failure, PEOPLE, PROJECTS,
    api::{Api, Socket},
};
use serde_json::{Value, json};
use std::collections::HashMap;

const TEAM: usize = PEOPLE / PROJECTS;

pub(crate) struct Share {
    pub source: Value,
}

pub(crate) struct Link {
    pub worker: Socket,
    pub viewer: Socket,
    /// The body with which the worker asks whether this viewer may still read.
    pub check: Value,
}

pub(crate) struct Links {
    pub shares: Vec<Share>,
    pub open: Vec<Link>,
}

/// A well-formed device key. The last character of 32 encoded bytes has only 16 valid values.
fn key(letter: char) -> String {
    format!("{}A", letter.to_string().repeat(42))
}

fn text(value: &Value, name: &str) -> Result<String, Failure> {
    Ok(value[name].as_str().ok_or("missing field")?.to_owned())
}

fn with(mut body: Value, fields: Value) -> Value {
    if let (Some(body), Value::Object(fields)) = (body.as_object_mut(), fields) {
        body.extend(fields);
    }
    body
}

/// Person 0 of each team owns a project and shares one conversation with the others.
async fn project(api: &Api, index: usize) -> Result<(String, Share), Failure> {
    let owner = Some(index * TEAM);
    let project = format!("load-{index}");
    let path = format!("/v1/projects/{project}");
    api.post(owner, "/v1/projects", json!({"id":project,"name":project}))
        .await?;
    let device = json!({"publicKey":key('B'),"proof":key('C')});
    for member in 1..TEAM {
        let invited = api
            .post(owner, &format!("{path}/invitations"), device.clone())
            .await?;
        let accept = with(device.clone(), json!({"link":invited["link"]}));
        api.post(
            Some(index * TEAM + member),
            "/v1/invitations/accept",
            accept,
        )
        .await?;
    }
    let source = format!("branch_load{index:0>17}");
    let share = json!({"requestId":"load","sourceId":source,"audience":"project"});
    let share = api.post(owner, &format!("{path}/shares"), share).await?;
    let share = format!("{path}/shares/{}", text(&share, "id")?);
    let issued = api
        .post(owner, &format!("{share}/source"), json!({}))
        .await?;
    let source = json!({"sourceId":source,"ticket":issued["ticket"]});
    let share_path = format!("{share}/relay");
    let share = Share { source };
    api.post(None, "/v1/branch-source", share.pending()).await?;
    Ok((share_path, share))
}

impl Share {
    pub(crate) fn pending(&self) -> Value {
        let action = json!({"action":"pending","publicKey":key('D')});
        with(self.source.clone(), action)
    }
}

async fn open(
    api: &Api,
    index: usize,
    path: &str,
    share: &Share,
    count: usize,
) -> Result<Vec<Link>, Failure> {
    let mut viewers = HashMap::new();
    for number in 0..count {
        let viewer = index * TEAM + 1 + number % (TEAM - 1);
        let grant = api
            .post(Some(viewer), path, json!({"publicKey":key('B')}))
            .await?;
        viewers.insert(text(&grant, "connectionId")?, text(&grant, "ticket")?);
    }
    let waiting = api.post(None, "/v1/branch-source", share.pending()).await?;
    let mut links = Vec::new();
    for grant in waiting.as_array().ok_or("no grants")? {
        let id = text(grant, "connectionId")?;
        let ticket = viewers.remove(&id).ok_or("unknown connection")?;
        links.push(Link {
            worker: api.relay(&text(grant, "ticket")?).await?,
            viewer: api.relay(&ticket).await?,
            check: with(
                share.source.clone(),
                json!({"action":"check","connectionId":id}),
            ),
        });
    }
    Ok(links)
}

pub(crate) async fn prepare(api: &Api, count: usize) -> Result<Links, Failure> {
    let teams = (0..PROJECTS).map(async |index| {
        let (path, share) = project(api, index).await?;
        let mine = count / PROJECTS + usize::from(index < count % PROJECTS);
        let open = open(api, index, &path, &share, mine).await?;
        Ok::<_, Failure>((share, open))
    });
    let mut links = Links {
        shares: Vec::new(),
        open: Vec::new(),
    };
    for (share, open) in futures_util::future::try_join_all(teams).await? {
        links.shares.push(share);
        links.open.extend(open);
    }
    Ok(links)
}
