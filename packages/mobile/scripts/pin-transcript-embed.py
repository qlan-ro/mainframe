import hashlib
import pathlib
import sys
import zipfile

source, revision = sys.argv[1:]
source = pathlib.Path(source)
assert (source / "transcript.html").is_file()
assets = pathlib.Path(__file__).resolve().parents[1] / "assets"
archive = assets / "transcript-embed.zip"
with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as bundle:
    stylesheet = pathlib.Path(__file__).with_name("phone-transcript.css")
    bundle.writestr(zipfile.ZipInfo(stylesheet.name), stylesheet.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
    for asset in sorted(source.rglob("*")):
        if asset.is_file():
            entry = zipfile.ZipInfo(asset.relative_to(source).as_posix())
            content = asset.read_bytes()
            if entry.filename == "transcript.html":
                assert b"</head>" in content
                content = content.replace(b"</head>", b'<link rel="stylesheet" href="./phone-transcript.css"></head>')
            bundle.writestr(entry, content, compress_type=zipfile.ZIP_DEFLATED)
digest = hashlib.sha256(archive.read_bytes()).hexdigest()
(assets / "transcript-embed.json").write_text(
    f'{{"revision":"{revision}","sha256":"{digest}"}}\n'
)
