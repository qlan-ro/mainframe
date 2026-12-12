import { expect, it } from 'vitest';
import { inferLanguage } from '../file-types';

it.each([
  ['/path/to/file.ts', 'typescript'],
  ['/path/to/Component.tsx', 'typescript'],
  ['/path/to/file.js', 'javascript'],
  ['/path/to/file.jsx', 'javascript'],
  ['config.json', 'json'],
  ['README.md', 'markdown'],
  ['styles.css', 'css'],
  ['index.html', 'html'],
  ['script.py', 'python'],
  ['main.rs', 'rust'],
  ['config.yaml', 'yaml'],
  ['config.yml', 'yaml'],
  ['Cargo.toml', 'toml'],
  ['main.go', 'go'],
  ['schema.sql', 'sql'],
  ['script.sh', 'shell'],
  ['install.bash', 'shell'],
  ['App.scala', 'scala'],
  ['Main.java', 'java'],
  ['FILE.TS', 'typescript'],
  ['FILE.PY', 'python'],
  ['file.unknownext', 'plaintext'],
  ['bin/go', 'plaintext'],
])('maps %s to %s', (path, language) => {
  expect(inferLanguage(path)).toBe(language);
});
