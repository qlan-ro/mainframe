//! What `result_show` takes: the schema the model sees and the struct that enforces it.

use std::ops::RangeInclusive;

use serde::Deserialize;
use serde_json::{Value, json};
use url::Url;

use crate::errors::ToolError;
use crate::input::{
    Validate, check_len, check_opt_id, check_opt_len, id_schema, object_schema, string_schema,
};

const PATH_MAX: usize = 1024;
const URL_MAX: usize = 2048;
const FINDINGS_MAX: usize = 100;
const FINDING_MAX: usize = 300;
const TITLE_MAX: usize = 120;
const POINTS: RangeInclusive<usize> = 2..=60;
const LABEL_MAX: usize = 24;
const COLUMNS: RangeInclusive<usize> = 2..=4;
const ROWS_MAX: usize = 20;
const CELL_MAX: usize = 120;

pub(super) fn properties() -> Value {
    json!({
        "kind": { "enum": ["change", "findings", "chart"] },
        "chatId": id_schema("The session that did the work. Default: this chat."),
        "before": string_schema(PATH_MAX, "Picture file: PNG, JPEG, GIF or WebP, up to 5 MB."),
        "after": string_schema(PATH_MAX, "Picture file, taken like before."),
        "prUrl": string_schema(URL_MAX, "The pull request's https address."),
        "findings": {
            "type": "array",
            "minItems": 1,
            "maxItems": FINDINGS_MAX,
            "items": object_schema(
                json!({
                    "severity": { "enum": ["high", "medium", "low"] },
                    "text": string_schema(FINDING_MAX, "The problem in one short sentence."),
                    "path": string_schema(PATH_MAX, "The file it is in."),
                    "line": { "type": "integer", "minimum": 1 }
                }),
                &["severity", "text"],
            )
        },
        "title": string_schema(TITLE_MAX, "What the chart measures. Read aloud, not drawn."),
        "style": {
            "enum": ["bars", "line"],
            "description": "Default bars. line suits many points."
        },
        "points": {
            "type": "array",
            "minItems": POINTS.start(),
            "maxItems": POINTS.end(),
            "description": "Oldest first. The last one is highlighted.",
            "items": object_schema(
                json!({
                    "label": string_schema(LABEL_MAX, "Short, such as 4 Jan."),
                    "value": { "type": "number" },
                    "text": string_schema(LABEL_MAX, "The value as people read it, such as 6m 10s.")
                }),
                &["label", "value"],
            )
        },
        "table": object_schema(
            json!({
                "columns": cells_schema(),
                "rows": {
                    "type": "array", "minItems": 1, "maxItems": ROWS_MAX, "items": cells_schema()
                }
            }),
            &["columns", "rows"],
        )
    })
}

fn cells_schema() -> Value {
    json!({
        "type": "array",
        "minItems": COLUMNS.start(),
        "maxItems": COLUMNS.end(),
        "items": { "type": "string", "maxLength": CELL_MAX }
    })
}

#[derive(Debug, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub(super) enum Input {
    Change {
        chat_id: Option<String>,
        before: String,
        after: String,
        pr_url: Option<String>,
    },
    Findings {
        chat_id: Option<String>,
        findings: Vec<Finding>,
    },
    Chart {
        chat_id: Option<String>,
        title: String,
        #[serde(default)]
        style: Style,
        points: Vec<Point>,
        table: Option<Table>,
    },
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Severity {
    High,
    Medium,
    Low,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Finding {
    #[serde(rename = "severity")]
    _severity: Severity,
    text: String,
    path: Option<String>,
    line: Option<u32>,
}

#[derive(Debug, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) enum Style {
    #[default]
    Bars,
    Line,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Point {
    label: String,
    value: f64,
    text: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Table {
    columns: Vec<String>,
    rows: Vec<Vec<String>>,
}

impl Validate for Input {
    fn validate(&self) -> Result<(), ToolError> {
        match self {
            Self::Change {
                chat_id,
                before,
                after,
                pr_url,
            } => {
                check_opt_id("chatId", chat_id.as_deref())?;
                check_len("before", before, 1, PATH_MAX)?;
                check_len("after", after, 1, PATH_MAX)?;
                pr_url.as_deref().map_or(Ok(()), check_url)
            }
            Self::Findings { chat_id, findings } => {
                check_opt_id("chatId", chat_id.as_deref())?;
                check_count("findings", findings.len(), &(1..=FINDINGS_MAX))?;
                findings.iter().try_for_each(Validate::validate)
            }
            Self::Chart {
                chat_id,
                title,
                style,
                points,
                table,
            } => {
                check_opt_id("chatId", chat_id.as_deref())?;
                check_len("title", title.trim(), 1, TITLE_MAX)?;
                check_count("points", points.len(), &POINTS)?;
                points.iter().try_for_each(Validate::validate)?;
                if *style == Style::Bars && points.iter().any(|point| point.value < 0.0) {
                    return Err(ToolError::invalid(
                        "bars can't show values below 0; use style=line",
                    ));
                }
                table.as_ref().map_or(Ok(()), Validate::validate)
            }
        }
    }
}

impl Validate for Finding {
    fn validate(&self) -> Result<(), ToolError> {
        check_len("findings.text", self.text.trim(), 1, FINDING_MAX)?;
        if let Some(path) = &self.path {
            check_len("findings.path", path, 1, PATH_MAX)?;
        }
        match self.line {
            Some(0) => Err(ToolError::invalid("findings.line starts at 1")),
            Some(_) if self.path.is_none() => {
                Err(ToolError::invalid("findings.line needs findings.path"))
            }
            _ => Ok(()),
        }
    }
}

impl Validate for Point {
    fn validate(&self) -> Result<(), ToolError> {
        check_len("points.label", self.label.trim(), 1, LABEL_MAX)?;
        check_opt_len("points.text", self.text.as_deref(), LABEL_MAX)
    }
}

impl Validate for Table {
    fn validate(&self) -> Result<(), ToolError> {
        check_count("table.columns", self.columns.len(), &COLUMNS)?;
        check_count("table.rows", self.rows.len(), &(1..=ROWS_MAX))?;
        if self.rows.iter().any(|row| row.len() != self.columns.len()) {
            return Err(ToolError::invalid("each table row needs one cell a column"));
        }
        let mut cells = self.columns.iter().chain(self.rows.iter().flatten());
        cells.try_for_each(|cell| check_len("table cell", cell, 0, CELL_MAX))
    }
}

fn check_count(
    field: &str,
    count: usize,
    allowed: &RangeInclusive<usize>,
) -> Result<(), ToolError> {
    if allowed.contains(&count) {
        return Ok(());
    }
    let (min, max) = (allowed.start(), allowed.end());
    Err(ToolError::invalid(format!(
        "{field} must have {min} to {max} entries"
    )))
}

fn check_url(url: &str) -> Result<(), ToolError> {
    check_len("prUrl", url, 1, URL_MAX)?;
    let parsed = Url::parse(url).ok();
    if parsed.is_some_and(|url| url.scheme() == "https" && url.has_host())
        && !url.contains(char::is_whitespace)
    {
        return Ok(());
    }
    Err(ToolError::invalid("prUrl must be an https address"))
}
