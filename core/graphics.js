/**
 * Brand graphic elements, drawn in code so they always match the tokens.
 *
 * The Lissajous mark is the brand's signature curve:
 *   x = sin(a·t + δ),  y = sin(b·t)
 * Templates choose fixed a/b/δ values, so the same template always draws the
 * same mark. Brand rule: at most ONE Lissajous per page or slide.
 *
 * Colors come from CSS custom properties, so a token change recolors the mark.
 * Runs in Node and the browser.
 */

/** SVG path data for a Lissajous curve inside a size × size box. */
export function lissajousPath({ a = 3, b = 2, delta = Math.PI / 2, size = 200, padding = 8, samples = 720 } = {}) {
  const r = size / 2 - padding;
  const c = size / 2;
  const points = [];
  for (let i = 0; i <= samples; i++) {
    const t = (i / samples) * Math.PI * 2;
    const x = c + r * Math.sin(a * t + delta);
    const y = c + r * Math.sin(b * t);
    points.push(`${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return `M${points.join('L')}Z`;
}

/**
 * Inline SVG for the Lissajous mark. Color follows the surrounding text color
 * (set it with `color:` in the template). Line weight comes from the
 * --graphic-stroke custom property, in units of the 200-unit drawing, so each
 * template sets a weight that suits its size (tokens: stroke.graphic-doc,
 * stroke.graphic-slide).
 */
export function lissajousSvg({ a = 3, b = 2, delta = Math.PI / 2, stroke = 'currentColor', label = '' } = {}) {
  const size = 200;
  const d = lissajousPath({ a, b, delta, size });
  const aria = label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"';
  return `<svg class="bb-lissajous" viewBox="0 0 ${size} ${size}" ${aria} xmlns="http://www.w3.org/2000/svg"><path d="${d}" fill="none" stroke="${stroke}" style="stroke-width: var(--graphic-stroke, 2)" pathLength="1"/></svg>`;
}
