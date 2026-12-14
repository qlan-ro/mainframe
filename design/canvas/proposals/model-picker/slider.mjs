import { icon } from './icons.mjs';

const at = (index, count) => (count > 1 ? index / (count - 1) : 0);

/** Every name up to six stops; from seven on, the ends and the shown one. */
const named = (index, count, shown) => count <= 6 || index === 0 || index === count - 1 || index === shown;

/**
 * One track for effort and permissions.
 * A solid thumb is what applies. A dashed one is inherited. `ask` draws an outline on a stop that is not applied yet.
 * `drag` (0–1) is the pointer's place before release.
 */
export function stepSlider({ id, label, stops, value, ask, drag, look = 'set', note, focus, describedBy }) {
  const count = stops.length;
  const index = stops.findIndex((stop) => stop.id === value);
  const askIndex = ask ? stops.findIndex((stop) => stop.id === ask) : -1;
  const shown = drag != null ? Math.round(drag * (count - 1)) : askIndex >= 0 ? askIndex : index;
  const progress = drag ?? at(index, count);
  const stop = stops[shown];
  const applied = drag != null ? stop : stops[index];
  const thumbed = index >= 0 && look !== 'unknown';
  const origin = drag != null && shown !== index && index >= 0;
  return `<div class="step" data-k="${id}" data-slider="${id}" data-look="${look}" ${drag != null ? 'data-drag' : ''} ${applied?.tone ? `data-tone="${applied.tone}"` : ''}>
<div class="track${focus ? ' is-focus' : ''}" data-k="track" role="slider" tabindex="${look === 'locked' ? -1 : 0}" aria-label="${label}" aria-valuemin="0" aria-valuemax="${count - 1}" ${shown >= 0 ? `aria-valuenow="${shown}"` : ''} aria-valuetext="${stop?.label ?? 'Not set'}" aria-orientation="horizontal" ${look === 'locked' ? 'aria-disabled="true"' : ''} ${describedBy ? `aria-describedby="${describedBy}"` : ''} style="--p:${progress}">
<i class="fill" data-k="fill"></i>
${stops.map((item, i) => `<i class="stop${origin && i === index ? ' is-origin' : ''}" data-k="s${i}" style="--i:${at(i, count)}">${item.icon ? icon(item.icon, 14) : ''}</i>`).join('')}
${askIndex >= 0 ? `<i class="ask" data-k="ask" ${stops[askIndex].tone ? `data-tone="${stops[askIndex].tone}"` : ''} style="--i:${at(askIndex, count)}">${stops[askIndex].icon ? icon(stops[askIndex].icon, 14) : ''}</i>` : ''}
${thumbed ? `<i class="thumb" data-k="thumb">${look === 'locked' ? icon('lock', 12) : applied?.icon ? icon(applied.icon, 14) : ''}</i>` : ''}
</div>
<div class="names" data-k="names" aria-hidden="true">${stops
    .map((item, i) =>
      named(i, count, shown)
        ? `<span data-k="n${i}" class="${i === shown && look !== 'unknown' ? 'is-on' : ''} ${i === 0 ? 'is-first' : i === count - 1 ? 'is-last' : ''}" style="--i:${at(i, count)}">${item.label}</span>`
        : '',
    )
    .join('')}</div>
${note ?? ''}
</div>`;
}

/** The same box with nothing to slide: no levels, or a single one. */
export const emptySlider = (text) =>
  `<div class="step" data-k="effort" data-look="off"><div class="track" data-k="track"><span class="inside" data-k="inside">${text}</span></div><div class="names" data-k="names"></div></div>`;

export const bars = (levels, level, mode) => {
  const index = levels.indexOf(level);
  return `<span class="bars" data-k="bars" data-mode="${mode}">${levels
    .map(
      (id, i) =>
        `<i data-k="${id}" data-act="bar" data-level="${id}" class="${i <= index ? 'is-on' : ''}"><b style="height:${5 + Math.round((9 * i) / (levels.length - 1))}px"></b></i>`,
    )
    .join('')}</span>`;
};
