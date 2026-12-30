#!/usr/bin/env python3
"""Implements the pattern grep for verify-gate.sh (see that file for the rule
this enforces). Kept as a separate module because reliably matching forbidden
patterns needs a token-aware pass, not a bare line grep:

  * a bare word regex flags `unsafe`/`anyhow` inside string literals and comments
    (`"unsafe path detected"`, `warn!("proceeding anyhow")`) — false positives on
    validation/log strings this daemon is guaranteed to contain;
  * counting `{`/`}` per raw line to find the end of a `#[cfg(test)]` module
    miscounts when a brace lives inside a string/char literal (`let s = "{";`),
    leaking or truncating the test-exempt mask.

So we first lex each file into a "masked" copy where every string literal, char
literal, line comment, and block comment is blanked to spaces (newlines kept, so
line indices are preserved). All matching and brace counting then runs on the
masked code, which contains only real tokens.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

from verify_gate_files import preload, read_source, resolved, rust_files
from verify_gate_lexer import mask_code
from arch_tiers import check_document
from verify_gate_ratchet import check_ratchet
from verify_gate_rules import check_retired_sources, scan_conventions, check_lengths
from verify_gate_sources import check_integration_sources, source_root, test_only_files, test_spans, in_test_span


ALWAYS_FORBIDDEN = [
    (re.compile(r"\bunsafe\b"), "unsafe"),
    (re.compile(r"\btodo!\("), "todo!("),
    (re.compile(r"\bunimplemented!\("), "unimplemented!("),
    (re.compile(r"\bstatic\s+mut\b"), "static mut"),
    (re.compile(r"\blazy_static\b"), "lazy_static"),
    (re.compile(r"std::thread::spawn"), "std::thread::spawn"),
    (re.compile(r"\banyhow\b"), "anyhow"),
]

# The crate-level `#![forbid(unsafe_code)]` declaration is the mechanism that
# enforces the unsafe ban; `\bunsafe\b` already won't match `unsafe_code` (the
# trailing `_` is a word char, so there is no boundary), but keep the explicit
# guard so a future rule change can't accidentally trip its own grep.
FORBID_DECLARATION = re.compile(r"#!\[forbid\(unsafe_code\)\]")

# panic! is test-exempt like unwrap/expect: reject it outside
# #[cfg(test)] code and main.rs boot, and tests use it idiomatically.
UNWRAP_EXPECT = [
    (re.compile(r"\bpanic!\("), "panic!("),
    (re.compile(r"\.unwrap\("), ".unwrap("),
    (re.compile(r"\.expect\("), ".expect("),
]



def is_main_boot(path: Path) -> bool:
    return path.name == "main.rs" and path.parent.name == "src" and "mainframe-daemon" in path.parts


def is_binary_crate(path: Path) -> bool:
    """The daemon binary crate may use `anyhow` at its top level.
    Library crates may not."""
    return "mainframe-daemon" in path.parts


def scan_file(path: Path, test_files: set[Path] | None = None) -> list[str]:
    violations = []
    text = read_source(path)
    raw_lines = text.splitlines()
    masked = mask_code(text)
    masked_lines = masked.splitlines(keepends=True)
    spans = test_spans(masked, text)
    if test_files is None:
        test_files = test_only_files(source_root(path))
    file_is_test_exempt = is_main_boot(path) or resolved(path) in test_files
    anyhow_exempt = is_binary_crate(path)

    # Whole-file searches rule most patterns out before the per-line pass.
    forbidden = [
        (pattern, label) for pattern, label in ALWAYS_FORBIDDEN
        if label.split()[0] in masked and pattern.search(masked) and not (label == "anyhow" and anyhow_exempt)
    ]
    unwraps = [] if file_is_test_exempt else [entry for entry in UNWRAP_EXPECT if entry[0].search(masked)]
    if not forbidden and not unwraps:
        return violations

    offset = 0
    for idx, code in enumerate(masked_lines):
        source = raw_lines[idx].strip()

        for pattern, label in forbidden:
            if pattern.search(code) and not FORBID_DECLARATION.search(code):
                violations.append(f"{path}:{idx + 1}: forbidden pattern `{label}`: {source}")

        for pattern, label in unwraps:
            for match in pattern.finditer(code):
                if not in_test_span(spans, offset + match.start()):
                    violations.append(f"{path}:{idx + 1}: forbidden pattern `{label}`: {source}")
        offset += len(code)

    return violations


def main() -> int:
    if len(sys.argv) != 2:
        print("usage: verify_gate.py <crates_dir>", file=sys.stderr)
        return 2

    crates_dir = Path(sys.argv[1]).resolve()
    if not crates_dir.is_dir():
        print(f"crates dir not found: {crates_dir}", file=sys.stderr)
        return 2

    preload(crates_dir.parent)
    all_violations = check_integration_sources(crates_dir)
    test_files = test_only_files(crates_dir)
    sleep_allowed = set(json.loads((Path(__file__).parent / "test_sleep_allowlist.json").read_text()))
    for path in rust_files(crates_dir):
        all_violations.extend(scan_file(path, test_files))
        all_violations.extend(scan_conventions(path, test_files, sleep_allowed))
    limits = json.loads((Path(__file__).parent / "file_length_ratchet.json").read_text())
    all_violations.extend(check_retired_sources(crates_dir.parent))
    all_violations.extend(check_lengths(crates_dir, limits, test_files))
    all_violations.extend(check_ratchet(crates_dir, limits))

    all_violations.extend(check_document(crates_dir, crates_dir.resolve().parents[2] / "docs/ARCHITECTURE.md"))

    if all_violations:
        print(f"verify-gate: {len(all_violations)} forbidden-pattern violation(s):\n")
        for v in all_violations:
            print(f"  {v}")
        return 1

    print("verify-gate: no forbidden patterns found.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
