use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TagColor {
    Blue,
    Red,
    Purple,
    Violet,
    Amber,
    Teal,
    Cyan,
    Green,
    Pink,
    Orange,
}

pub const TAG_PALETTE: [TagColor; 10] = [
    TagColor::Blue,
    TagColor::Red,
    TagColor::Purple,
    TagColor::Violet,
    TagColor::Amber,
    TagColor::Teal,
    TagColor::Cyan,
    TagColor::Green,
    TagColor::Pink,
    TagColor::Orange,
];

pub const RESERVED_TAG_PREFIX: &str = "has-";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    pub name: String,
    pub color: TagColor,
    pub created_at: String,
}
