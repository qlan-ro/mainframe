import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { desktopDependencies } from './desktop-dependencies.mjs';
import { isDesktopInput } from './instances.mjs';
import { JSDOM } from '../../packages/ui/node_modules/jsdom/lib/api.js';
import { areaForBoard, areaForPath, loadAreas, REPO } from './check.mjs';

const read = (file) => readFileSync(file, 'utf8');
const normalizeText = (text) => text.replace(/[\s\u200b]+/g, ' ').trim();

function ownedText(element) {
  return [...element.childNodes].flatMap((node, index) => {
    const text = node.nodeType === 3 && normalizeText(node.textContent);
    return text ? [[index, text]] : [];
  });
}

const boardSuffix = '.dc.html';

function frames(html) {
  const { window } = new JSDOM(html);
  try {
    return new Map(
      [...window.document.querySelectorAll('.dcb-crop[data-state] > .dcb-frame')].map((frame) => [
        frame.parentElement.dataset.state,
        {
          text: normalizeText(frame.textContent),
          ownedText: [frame, ...frame.querySelectorAll('*')].map(ownedText),
          controls: [...frame.querySelectorAll('input, textarea, select')].map((el) => [
            el.type === 'password' ? '' : el.value,
            el.checked,
            el.localName === 'select' ? [...el.options].map((option) => option.selected) : undefined,
          ]),
          structure: [...frame.querySelectorAll('*')].map((el) => [
            el.localName,
            el.parentElement.childElementCount,
            el.childElementCount,
            el.getAttribute('role'),
          ]),
          crop: [frame.parentElement.style.cssText, frame.style.cssText],
        },
      ]),
    );
  } finally {
    window.close();
  }
}

export function compareBoard(committed, fresh) {
  const before = frames(committed);
  const after = frames(fresh);
  if (!before.size || !after.size) {
    return [
      ...(!before.size ? ['committed board has no capture states'] : []),
      ...(!after.size ? ['fresh board has no capture states'] : []),
    ];
  }
  return [...new Set([...before.keys(), ...after.keys()])].flatMap((id) => {
    const old = before.get(id);
    const next = after.get(id);
    if (!old || !next) return [id + (old ? ' missing from capture' : ' added in capture')];
    const differences = [];
    if (old.text !== next.text) {
      let start = 0;
      while (old.text[start] === next.text[start]) start++;
      differences.push(
        id +
          ' text: ' +
          JSON.stringify(old.text.slice(start, start + 80)) +
          ' → ' +
          JSON.stringify(next.text.slice(start, start + 80)),
      );
    }
    if (old.text === next.text && JSON.stringify(old.ownedText) !== JSON.stringify(next.ownedText)) {
      differences.push(id + ' text placement changed');
    }
    for (const key of ['structure', 'crop', 'controls']) {
      if (JSON.stringify(old[key]) !== JSON.stringify(next[key])) differences.push(id + ' ' + key + ' changed');
    }
    return differences;
  });
}

function pixelDifferences(board, baseline, fresh) {
  return readdirSync(fresh)
    .filter((file) => file.startsWith(board + '.') && file.endsWith('.png'))
    .filter((file) => existsSync(join(baseline, file)))
    .flatMap((file) => {
      const args = ['-metric', 'AE', join(baseline, file), join(fresh, file), 'null:'];
      const modern = spawnSync('magick', ['compare', ...args], { encoding: 'utf8' });
      const result = modern.error?.code === 'ENOENT' ? spawnSync('compare', args, { encoding: 'utf8' }) : modern;
      if (result.status === 0) return [];
      if (result.status !== 1) throw new Error(result.error?.message ?? result.stderr);
      return [file + ' pixels changed (' + result.stderr.trim() + ')'];
    });
}

function report(fresh, selected) {
  const baseline = join(REPO, 'design/canvas/project');
  const exclusions = JSON.parse(read(join(REPO, 'design/tools/drift-unchecked.json')));
  const references = JSON.parse(read(join(REPO, 'design/tools/reference-boards.json')));
  for (const board of Object.keys(references)) exclusions[board] = 'Native phone reference';
  const config = loadAreas();
  const boards = Object.keys(JSON.parse(read(join(baseline, 'canvas.json'))).boards)
    .map((file) => file.slice(0, -boardSuffix.length))
    .sort();
  const changed = [];
  const unchecked = [];
  for (const board of boards) {
    if (board.startsWith(config.proposalBoardPrefix)) continue;
    const file = join(fresh, board + boardSuffix);
    const outside = selected && !selected.has(areaForBoard(config, board)?.id);
    const reason = exclusions[board] ?? (outside ? 'area outside this run' : null);
    if (reason) unchecked.push('- ' + board + ' — ' + reason);
    else if (!existsSync(file)) {
      const entry = '- ' + board + ' — missing fresh board';
      changed.push(entry);
      unchecked.push(entry);
    } else {
      const differences = [
        ...compareBoard(read(join(baseline, board + boardSuffix)), read(file)),
        ...pixelDifferences(board, process.env.DESIGN_DRIFT_BASELINE_PNGS ?? baseline, fresh),
      ];
      for (const diff of differences.filter((entry) => entry.endsWith('board has no capture states'))) {
        unchecked.push('- ' + board + ' — ' + diff);
      }
      if (differences.length) {
        const pictures = readdirSync(fresh).filter((name) => name.startsWith(board + '.') && name.endsWith('.png'));
        changed.push(
          '- ' +
            board +
            '\n' +
            [...differences, ...pictures.map((name) => 'Capture image: ' + name)]
              .map((diff) => '  - ' + diff)
              .join('\n'),
        );
      }
    }
  }
  process.stdout.write(
    ['## Changed boards', ...changed, ...(changed.length ? [] : ['None']), '', '## Not checked', ...unchecked].join(
      '\n',
    ) + '\n',
  );
  return changed.length ? 1 : 0;
}

function lockChanged(base) {
  const options = { cwd: REPO, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 };
  const common = execFileSync('git', ['merge-base', '--end-of-options', base, 'HEAD'], options).trim();
  const lock = (rev) => spawnSync('git', ['show', rev + ':pnpm-lock.yaml'], options);
  const old = lock(common);
  const current = lock('HEAD');
  if (old.status !== 0 || current.status !== 0) return true;
  return desktopDependencies(old.stdout) !== desktopDependencies(current.stdout);
}

function changedAreas(base) {
  const files = execFileSync(
    'git',
    ['diff', '--name-only', '--no-renames', '-z', '--end-of-options', base + '...HEAD'],
    {
      cwd: REPO,
      encoding: 'utf8',
    },
  ).split('\0');
  const config = loadAreas();
  const selected = new Set(files.map((file) => areaForPath(config, file)?.id).filter(Boolean));
  const changed = (file) => (file === 'pnpm-lock.yaml' ? lockChanged(base) : isDesktopInput(file));
  if (selected.size || files.some(changed)) {
    return new Set(
      config.areas
        .filter(({ id }) => existsSync(join(REPO, 'design/canvas/capture/areas', id + '.mts')))
        .map(({ id }) => id),
    );
  }
  return selected;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [arg, flag, base] = process.argv.slice(2);
  if (arg === '--areas' && flag) process.stdout.write([...changedAreas(flag)].sort().join('\n') + '\n');
  else if (arg && (!flag || (flag === '--base' && base))) {
    process.exitCode = report(arg, base ? changedAreas(base) : null);
  } else {
    console.error('Usage: drift.mjs <capture-directory> [--base <ref>] | --areas <ref>');
    process.exitCode = 2;
  }
}
