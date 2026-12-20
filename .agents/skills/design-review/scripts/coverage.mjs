import { readFile } from 'node:fs/promises';

const [indexPath, verdictsPath] = process.argv.slice(2);
if (!indexPath) throw Error('Usage: node coverage.mjs INDEX.json [VERDICTS.json]');
const records = JSON.parse(await readFile(indexPath, 'utf8'));

function expected() {
  const keys = [];
  for (const { id, views } of records) {
    for (const pass of ['product', 'window', 'system']) keys.push(pass + '/' + id);
    for (const view of Object.keys(views)) {
      if (view === 'window') continue;
      const split = view.lastIndexOf('-');
      keys.push(view.slice(split + 1) + '/' + id + '-' + view.slice(0, split));
    }
  }
  if (!keys.length || keys.length !== new Set(keys).size) throw Error('Empty or ambiguous review IDs');
  return keys;
}

function check(keys, verdicts) {
  const unexpected = Object.keys(verdicts).filter((key) => !keys.includes(key));
  if (unexpected.length) throw Error('Unplanned units: ' + unexpected.join(', '));
  const pending = [];
  const gaps = [];
  for (const key of keys) {
    const value = verdicts[key];
    if (typeof value !== 'string' || !/^(finding|keep|gap) \S/.test(value.trim())) pending.push(key);
    else if (value.trim().startsWith('gap ')) gaps.push(key);
  }
  const result = { total: keys.length, reviewed: keys.length - pending.length - gaps.length, pending, gaps };
  process.stdout.write(JSON.stringify(result) + '\n');
  if (pending.length || gaps.length) process.exitCode = 1;
}

const keys = expected();
if (verdictsPath) check(keys, JSON.parse(await readFile(verdictsPath, 'utf8')));
else process.stdout.write(JSON.stringify(Object.fromEntries(keys.map((key) => [key, ''])), null, 2) + '\n');
