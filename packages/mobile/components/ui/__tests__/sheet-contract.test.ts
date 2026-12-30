// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const MOBILE_ROOT = path.resolve(__dirname, '../../..');

const BANNED_RN_SCROLL_IMPORTS = ['ScrollView', 'FlatList', 'SectionList', 'VirtualizedList'];

// These two nest their own `BottomSheetFlatList` under non-scrolling chrome (a terminal
// pane, a launch-config list) — dynamic sizing would race with that scrollable's own
// content-size writer (see plan's "Established facts" #3), so they opt out via fixedHeight.
const FIXED_HEIGHT_ALLOWLIST = new Set([
  'components/ui/sheet.tsx',
  'components/sandbox/ConsoleSheet.tsx',
  'components/sandbox/LaunchConfigSheet.tsx',
]);

const GORHOM_SCROLLABLE_ALLOWLIST = new Set([
  'components/ui/sheet.tsx',
  'components/sandbox/ConsoleSheet.tsx',
  'components/sandbox/LaunchConfigSheet.tsx',
]);

function listTrackedTsxFiles(): string[] {
  const output = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'app', 'components'],
    { cwd: MOBILE_ROOT, encoding: 'utf8' },
  );
  return output
    .split('\0')
    .filter((line) => line.endsWith('.tsx'))
    .filter((line) => !line.includes('__tests__/') && !line.includes('.test.'));
}

function readSource(file: string): string {
  return readFileSync(path.join(MOBILE_ROOT, file), 'utf8');
}

/** Named (non type-only) import specifiers a file pulls from the given module. */
function importsFrom(source: string, moduleName: string): string[] {
  const regex = new RegExp(`import\\s+(type\\s+)?\\{([^}]*)\\}\\s*from\\s*['"]${moduleName}['"]`, 'g');
  const names: string[] = [];
  for (const match of source.matchAll(regex)) {
    if (match[1]) continue;
    for (const raw of match[2].split(',')) {
      const specifier = raw.trim();
      if (!specifier || specifier.startsWith('type ')) continue;
      names.push(specifier.split(/\s+as\s+/)[0].trim());
    }
  }
  return names;
}

function sheetTagsWithPercent(source: string): boolean {
  for (const match of source.matchAll(/<Sheet\b[^]*?>/g)) {
    if (match[0].includes('%')) return true;
  }
  return false;
}

const allTsxFiles = listTrackedTsxFiles();

function isSheetFile(file: string): boolean {
  const source = readSource(file);
  return (
    /from\s*['"](?:\.\.\/)*ui\/sheet['"]/.test(source) ||
    /from\s*['"](?:\.\.\/)*ui\/sheet-row['"]/.test(source) ||
    /from\s*['"]@gorhom\/bottom-sheet['"]/.test(source)
  );
}

describe('sheet sizing/scrolling contract', () => {
  const sheetFiles = allTsxFiles.filter(isSheetFile);

  it('includes the sheet primitive and the screens that use it', () => {
    expect(sheetFiles).toContain('components/ui/sheet.tsx');
    expect(sheetFiles.some((file) => file !== 'components/ui/sheet.tsx')).toBe(true);
    expect(allTsxFiles.some((file) => file.startsWith('app/'))).toBe(true);
  });

  it('never nests a plain React Native scroll container in a sheet file', () => {
    const violations = sheetFiles
      .map((file) => ({
        file,
        offenders: importsFrom(readSource(file), 'react-native').filter((name) =>
          BANNED_RN_SCROLL_IMPORTS.includes(name),
        ),
      }))
      .filter((entry) => entry.offenders.length > 0);

    const message = violations
      .map(
        (v) => `${v.file}: imports ${v.offenders.join(', ')} from 'react-native' — use the sheet's scroll mode instead`,
      )
      .join('\n');

    expect(violations, message).toEqual([]);
  });

  it('never sizes a <Sheet> element as a percentage of the screen', () => {
    const violations = sheetFiles.filter((file) => sheetTagsWithPercent(readSource(file)));
    expect(violations, violations.join('\n')).toEqual([]);
  });

  it('restricts fixedHeight to the sheets that nest their own scrollable', () => {
    const violations = sheetFiles.filter(
      (file) => /\bfixedHeight\s*[={]/.test(readSource(file)) && !FIXED_HEIGHT_ALLOWLIST.has(file),
    );
    expect(violations, violations.join('\n')).toEqual([]);
  });

  it('imports the gorhom scrollables only from the sheet primitive and its allowed consumers', () => {
    const violations = allTsxFiles.filter((file) => {
      if (GORHOM_SCROLLABLE_ALLOWLIST.has(file)) return false;
      const names = importsFrom(readSource(file), '@gorhom/bottom-sheet');
      return names.includes('BottomSheetScrollView') || names.includes('BottomSheetFlatList');
    });
    expect(violations, violations.join('\n')).toEqual([]);
  });
});
