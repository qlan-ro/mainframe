// node design/canvas/proposals/model-picker/build.mjs — writes Proposal-ModelPicker-MobileSheet.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sheetBody } from './sheet.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT = join(HERE, '../../project');
const read = (name) => readFileSync(join(HERE, name), 'utf8');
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

const script = `class Component extends DCLogic {
  renderVals() { return { mode: this.props.mode ?? 'light' }; }
}`;

writeFileSync(
  join(PROJECT, 'Proposal-ModelPicker-MobileSheet.dc.html'),
  page({
    title: 'Model picker: mobile sheet',
    styles: ['theme.css', 'sliders.css', 'board.css', 'mobile.css'],
    body: sheetBody(),
    script,
    width: 2084,
    height: 968,
  }),
);
