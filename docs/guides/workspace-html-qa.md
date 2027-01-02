# Large HTML files in the workspace

Use these fixtures for #609 Open workspace HTML files up to 10 MiB and #612 Open HTML files in a browser tab.

Run this script in a scratch directory. It prints the path to a new folder with a project and a separate set of external files.

```sh
python3 - <<'PY'
from pathlib import Path
from tempfile import mkdtemp

root = Path(mkdtemp(prefix="html-qa-", dir=".")).resolve()
start = b"<!doctype html><title>Report</title><h1>Report</h1><!--"
end = b"--><p>End of report</p>"
for folder in ("project", "external"):
    directory = root / folder
    directory.mkdir()
    for name, size in [
        ("two.HtM", 2_097_152),
        ("above-two.hTmL", 2_097_153),
        ("ten.HtMl", 10_485_760),
        ("above-ten.hTM", 10_485_761),
        ("report.html.txt", 2_097_153),
    ]:
        padding = b"x" * (size - len(start) - len(end))
        (directory / name).write_bytes(start + padding + end)
print(root)
PY
```

Open `project` in an isolated workspace. Check the project files, then open the absolute paths under `external` as read-only files.

- `two.HtM`, `above-two.hTmL` and `ten.HtMl` should show both "Report" and "End of report" in the preview. The final paragraph follows all the padding, so a truncated file will miss it.
- `above-ten.hTM` should show "File too large (max 10 MB)".
- `report.html.txt` should show "File too large (max 2 MB)".

For the browser tab check, reuse `ten.HtMl` and look for the same final paragraph. Delete the generated folder after testing.
