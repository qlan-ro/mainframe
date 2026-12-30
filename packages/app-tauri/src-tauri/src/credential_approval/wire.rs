//! What the daemon answers on `/api/credentials`, read strictly: an action or a
//! value source this app does not know is refused rather than shown half.
//! Contract: `docs/projects/CREDENTIALS.md`.

use serde::{Deserialize, Serialize};

use super::text::{is_host, is_visible};

/// An enum whose variants are written to the wire and into the signature with
/// the same text.
macro_rules! wire_enum {
    ($name:ident { $($variant:ident => $text:literal),+ $(,)? }) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
        pub enum $name {
            $(#[serde(rename = $text)] $variant),+
        }

        impl $name {
            pub fn as_str(self) -> &'static str {
                match self {
                    $(Self::$variant => $text),+
                }
            }
        }
    };
}

wire_enum!(Action {
    Create => "create",
    Rename => "rename",
    ReplaceValue => "replace_value",
    ChangeRules => "change_rules",
    Grant => "grant",
    ReplaceKey => "replace_key",
});
wire_enum!(ValueSource {
    None => "none",
    Held => "held",
    WithApproval => "with_approval",
});
wire_enum!(Purpose {
    Agent => "agent",
    Automation => "automation",
    Voice => "voice",
});
wire_enum!(Access {
    Read => "read",
    ReadWrite => "read_write",
});
wire_enum!(Storage {
    Keychain => "keychain",
    Plaintext => "plaintext",
});
wire_enum!(Duration {
    Once => "once",
    Chat => "chat",
    Always => "always",
});
wire_enum!(GranteeKind {
    Project => "project",
    Bot => "bot",
});

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Credential {
    pub id: String,
    pub name: String,
    pub previous_name: Option<String>,
    pub purpose: Purpose,
    pub hosts: Vec<String>,
    pub access: Access,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sender {
    pub device_id: String,
    pub device_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Grantee {
    pub kind: GranteeKind,
    pub id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Grant {
    pub send: Option<String>,
    pub grantee: Grantee,
    pub grantee_name: String,
    pub project_id: String,
    pub project_name: String,
    pub access: Access,
    pub duration: Duration,
    pub chat_id: Option<String>,
    pub delegated: bool,
}

/// A change waiting for a person. The window shows this value and the
/// signature is built from the same one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Request {
    pub id: String,
    pub nonce: String,
    pub expires_at: i64,
    pub worker_id: String,
    pub action: Action,
    pub credential: Option<Credential>,
    pub value: ValueSource,
    pub value_from: Option<Sender>,
    pub storage: Option<Storage>,
    pub grant: Option<Grant>,
    pub new_public_key: Option<String>,
}

impl Request {
    /// Whether every signed field is one the window shows for this action, and
    /// all of its text can be seen.
    pub fn is_showable(&self) -> bool {
        self.has_the_fields_of_its_action() && self.text_is_visible()
    }

    fn has_the_fields_of_its_action(&self) -> bool {
        let stores = self.value != ValueSource::None;
        let renamed = self
            .credential
            .as_ref()
            .is_some_and(|c| c.previous_name.is_some());
        let own_fields = match self.action {
            Action::Create | Action::ReplaceValue => stores,
            Action::Rename => !stores && renamed,
            Action::ChangeRules => !stores,
            Action::Grant => !stores && self.grant.is_some(),
            Action::ReplaceKey => !stores && self.new_public_key.is_some(),
        };
        own_fields
            && self.credential.is_some() == (self.action != Action::ReplaceKey)
            && renamed == (self.action == Action::Rename)
            && self.storage.is_some() == stores
            && self.value_from.is_some() == (self.value == ValueSource::Held)
            && self.grant.is_some() == (self.action == Action::Grant)
            && self.new_public_key.is_some() == (self.action == Action::ReplaceKey)
            && self.grant.as_ref().is_none_or(|grant| {
                grant.chat_id.is_some() == (grant.duration != Duration::Always)
                    && !(grant.delegated && grant.chat_id.is_none())
            })
    }

    fn text_is_visible(&self) -> bool {
        let mut shown = vec![&self.id, &self.nonce, &self.worker_id];
        if let Some(credential) = &self.credential {
            shown.extend([&credential.id, &credential.name]);
            shown.extend(&credential.previous_name);
        }
        if let Some(sender) = &self.value_from {
            shown.extend([&sender.device_id, &sender.device_name]);
        }
        if let Some(grant) = &self.grant {
            shown.extend([&grant.grantee.id, &grant.grantee_name]);
            shown.extend([&grant.project_id, &grant.project_name]);
            shown.extend(&grant.chat_id);
            shown.extend(&grant.send);
        }
        shown.extend(&self.new_public_key);
        let hosts = self.credential.as_ref().map_or(&[][..], |c| &c.hosts);
        shown.into_iter().all(|text| is_visible(text)) && hosts.iter().all(|host| is_host(host))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisteredKey {
    pub key_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub worker_id: String,
    pub signing_key: Option<RegisteredKey>,
}

/// The rules a credential has now, to show beside the ones asked for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Rules {
    #[serde(skip_serializing)]
    pub id: String,
    pub hosts: Vec<String>,
    pub access: Access,
}
