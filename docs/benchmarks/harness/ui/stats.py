"""Median / slowest per case and the bootstrap 95% interval of B minus A.
    BENCH_DIR=... python3 stats.py <tag> [key] [A,B]"""
import json, os, random, statistics as S, sys
from collections import defaultdict
from pathlib import Path

tag = sys.argv[1]
key = (sys.argv[2:] + ['message2f'])[0]
A, B = (sys.argv[3:] + ['main,build'])[0].split(',')
D = Path(os.environ['BENCH_DIR']) / 'data' / tag


def load(arm):
    out, bad = defaultdict(list), 0
    for line in (D / f'{arm}.jsonl').read_text().splitlines():
        r = json.loads(line)
        if r.get('r') and key in r['r']['t'] and not r['r'].get('failure'):
            out[r['case']].append(r)
        else:
            bad += 1
    return out, bad


(a, bad_a), (b, bad_b) = load(A), load(B)
rnd = random.Random(467)
print(f'{tag} {key} failures {A} {bad_a} {B} {bad_b}')
for case in ('back', 'away', 'first-switch', 'reload', 'page'):
    x, y = ([r['r']['t'][key] for r in s[case]] for s in (a, b))
    if not x or not y:
        continue
    d = sorted(S.median(rnd.choices(y, k=len(y))) - S.median(rnd.choices(x, k=len(x))) for _ in range(10000))
    load1 = [S.median(r['load'][0] for r in s[case]) for s in (a, b)]
    print(f'| {case} | {S.median(x):.0f} / {max(x):.0f} | {S.median(y):.0f} / {max(y):.0f} '
          f'| {S.median(y) - S.median(x):+.0f} [{d[250]:+.0f}, {d[9749]:+.0f}] | {len(x)} / {len(y)} '
          f'| load {load1[0]:.1f}/{load1[1]:.1f}')
