// node design/canvas/proposals/model-picker/build.mjs — writes the Proposal-ModelPicker-* boards.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOARDS } from './boards.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT = join(HERE, '../../project');
const read = (name) => readFileSync(join(HERE, name), 'utf8');
const inline = (name) =>
  read(name)
    .replace(/^import [^;]*;\n/gm, '')
    .replace(/^export /gm, '');
const css = (names) => names.map(read).join('').trim();

const page = ({ title, styles, body, script, width, height }) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<style>
${css(styles)}
</style>
</helmet>
<main class="mp board" data-mode="{{ mode }}" style="width:${width}px;min-height:${height}px">
${body}
</main>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"mode":{"editor":"enum","options":["light","dark"],"default":"light"},"$preview":{"width":${width},"height":${height}}}'>
${script}
</script>
</body>
</html>
`;

const STILL = `class Component extends DCLogic {
  renderVals() { return { mode: this.props.mode ?? 'light' }; }
}`;

for (const { file, modules, script, ...board } of BOARDS) {
  const logic = modules ? `${modules.map(inline).join('\n')}\n${script}` : STILL;
  writeFileSync(join(PROJECT, `${file}.dc.html`), page({ ...board, script: logic }));
}
