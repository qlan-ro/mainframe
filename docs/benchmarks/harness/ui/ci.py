"""Pool several runs: medians and bootstrap 95% intervals of each arm minus the first one.
    BENCH_DIR=... python3 ci.py <tag[,tag]> [arms]"""
import json, os, random, statistics as S, sys
from pathlib import Path

random.seed(7)
tags = sys.argv[1].split(',')
arms = (sys.argv[2:] + ['main,build,after'])[0].split(',')
D = Path(os.environ['BENCH_DIR']) / 'data'
R = {a: {} for a in arms}
bad = {a: 0 for a in arms}
for tag in tags:
    for arm in arms:
        f = D / tag / f'{arm}.jsonl'
        for line in f.read_text().splitlines() if f.exists() else []:
            r = json.loads(line)
            if r.get('r') and not r['r'].get('failure'):
                R[arm].setdefault(r['case'], []).append(r)
            else:
                bad[arm] += 1
print('failed', bad)


def interval(x, y, n=4000):
    d = sorted(S.median(random.choices(y, k=len(y))) - S.median(random.choices(x, k=len(x))) for _ in range(n))
    return f'{S.median(y) - S.median(x):+.0f} [{d[int(.025 * n)]:+.0f}, {d[int(.975 * n)]:+.0f}]'


keys = dict(back=['message2f', 'full1f'], **{'first-switch': ['message2f', 'full1f']}, reload='sessionRow viewportFirst composerFirst dom message message2f'.split())
for case in ('reload', 'back', 'away', 'first-switch', 'page'):
    for key in keys.get(case, ['message2f']):
        X = {a: [r['r']['t'][key] for r in R[a].get(case, []) if key in r['r']['t']] for a in arms}
        if not all(X.values()):
            continue
        print(f'{case:12} {key:13}', ' | '.join(f'{a} {S.median(X[a]):.0f} (n{len(X[a])})' for a in arms), ' || ',
              ' ; '.join(f'{a}-{arms[0]} {interval(X[arms[0]], X[a])}' for a in arms[1:]))
