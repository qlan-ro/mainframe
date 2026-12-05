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
    for asset in sorted(source.rglob("*")):
        if asset.is_file():
            entry = zipfile.ZipInfo(asset.relative_to(source).as_posix())
            bundle.writestr(entry, asset.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
digest = hashlib.sha256(archive.read_bytes()).hexdigest()
(assets / "transcript-embed.json").write_text(
    f'{{"revision":"{revision}","sha256":"{digest}"}}\n'
)
