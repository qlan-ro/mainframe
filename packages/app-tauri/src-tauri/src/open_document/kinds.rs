/// How something is opened.
#[derive(Debug, PartialEq, Clone, Copy)]
pub(super) enum Kind {
    Folder,
    /// In the app the person chose for the type.
    Document,
    /// In an editor, because the app for the type may run it instead.
    Text,
}

/// Types whose apps only show them. Archives, disk images, Office files with
/// macros and anything that points to another file or address stay out.
const DOCUMENTS: &[&str] = &[
    "pdf", "epub", "rtf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp",
    "pages", "numbers", "key", "txt", "log", "md", "markdown", "csv", "tsv", "html", "htm",
    "xhtml", "png", "jpg", "jpeg", "gif", "webp", "avif", "heic", "heif", "bmp", "tif", "tiff",
    "ico", "svg", "psd", "sketch", "fig", "mp3", "m4a", "aac", "wav", "flac", "ogg", "opus", "aif",
    "aiff", "mp4", "m4v", "mov", "webm", "mkv", "avi", "mpg", "mpeg",
];

const SOURCES: &[&str] = &[
    "ts",
    "tsx",
    "mts",
    "cts",
    "js",
    "jsx",
    "mjs",
    "cjs",
    "vue",
    "svelte",
    "astro",
    "css",
    "scss",
    "sass",
    "less",
    "json",
    "jsonl",
    "jsonc",
    "json5",
    "yaml",
    "yml",
    "toml",
    "xml",
    "ini",
    "cfg",
    "conf",
    "properties",
    "plist",
    "lock",
    "py",
    "pyi",
    "ipynb",
    "rb",
    "rs",
    "go",
    "java",
    "kt",
    "kts",
    "gradle",
    "swift",
    "c",
    "h",
    "cc",
    "cpp",
    "cxx",
    "hh",
    "hpp",
    "m",
    "mm",
    "cs",
    "fs",
    "php",
    "pl",
    "lua",
    "r",
    "jl",
    "scala",
    "clj",
    "ex",
    "exs",
    "erl",
    "hs",
    "dart",
    "zig",
    "sql",
    "graphql",
    "gql",
    "proto",
    "prisma",
    "sh",
    "bash",
    "zsh",
    "fish",
    "ps1",
    "tf",
    "hcl",
    "cmake",
    "mk",
    "diff",
    "patch",
    "tex",
    "rst",
    "adoc",
    "org",
    "mdx",
    "csproj",
    "fsproj",
    "vbproj",
    "sln",
    "props",
    "example",
];

/// Text files known by their whole name.
const NAMES: &[&str] = &[
    "readme",
    "license",
    "changelog",
    "makefile",
    "dockerfile",
    "gemfile",
    "procfile",
    "codeowners",
    ".gitignore",
    ".gitattributes",
    ".gitmodules",
    ".dockerignore",
    ".editorconfig",
    ".env",
    ".npmrc",
    ".nvmrc",
    ".prettierrc",
    ".prettierignore",
    ".eslintrc",
    ".eslintignore",
    ".babelrc",
];

impl Kind {
    /// The kind of a file without an extension.
    pub(super) fn of_name(name: &str) -> Option<Self> {
        NAMES
            .contains(&name.to_lowercase().as_str())
            .then_some(Self::Text)
    }

    /// The kind of a file with this lowercase extension, if it is a known one.
    pub(super) fn of(extension: &str) -> Option<Self> {
        if DOCUMENTS.contains(&extension) {
            Some(Self::Document)
        } else if SOURCES.contains(&extension) {
            Some(Self::Text)
        } else {
            None
        }
    }
}
