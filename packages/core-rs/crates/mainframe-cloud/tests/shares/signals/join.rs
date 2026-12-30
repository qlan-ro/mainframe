use super::*;
use crate::support::person;
use mainframe_branch_channel::{Invitation, PeerIds};

/// The honest path of an invitation, with real devices on both ends and the real service between.
pub(super) async fn join(h: &Harness, owner: &Device, viewer: &Device) -> Team {
    let james = h.client(&person("James"));
    let olivia = h.client(&person("Olivia"));
    let james_membership = james.create_northwind().await.str("membershipId");
    let ids = PeerIds {
        user_id: james.get("/v1/me").await.str("id"),
        membership_id: james_membership.clone(),
    };
    let invited = owner.invite("northwind".into(), ids).await.unwrap();
    let sent = json!({"publicKey":invited.public_key,"proof":invited.proof});
    let path = format!("{NORTHWIND}/invitations");
    let invitation = james.post(&path, sent).await.str("link");
    let link = json!({"link":invitation});
    let preview = olivia.post("/v1/invitations/preview", link).await;
    let reply = viewer
        .accept(Invitation {
            project_id: preview.str("projectId"),
            secret: invited.secret,
            proof: preview.str("proof"),
            inviter: serde_json::from_value(preview.data()["inviter"].clone()).unwrap(),
            invitee: serde_json::from_value(preview.data()["invitee"].clone()).unwrap(),
        })
        .await
        .unwrap();
    let body = json!({"link":invitation,"publicKey":reply.public_key,"proof":reply.proof});
    let olivia_membership = olivia
        .post("/v1/invitations/accept", body)
        .await
        .str("membershipId");
    Team {
        invitation,
        james,
        olivia,
        james_membership,
        olivia_membership,
    }
}
