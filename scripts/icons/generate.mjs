/**
 * Writes the marks of the editors.
 *
 * The sources next to this file are the marks of the products, taken from the
 * place named in editor-icons.json. They are turned into components of
 * React, so the app ships them itself and can paint the ones that are plain
 * black in the colour of the text around them.
 *
 * Usage:
 *   node scripts/icons/generate.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { format, resolveConfig } from 'prettier';

const here = path.dirname(fileURLToPath(import.meta.url));
const manifestPath = path.join(here, 'editor-icons.json');
const sourcesDir = path.join(here, 'sources');
const outputPath = path.resolve(here, '..', '..', 'src', 'components', 'EditorIcon.tsx');

/** The attributes whose name is not the same in React. */
const ATTRIBUTES = {
  class: 'className',
  for: 'htmlFor',
  'clip-path': 'clipPath',
  'clip-rule': 'clipRule',
  'color-interpolation-filters': 'colorInterpolationFilters',
  'enable-background': 'enableBackground',
  'fill-opacity': 'fillOpacity',
  'fill-rule': 'fillRule',
  'font-family': 'fontFamily',
  'font-size': 'fontSize',
  'font-weight': 'fontWeight',
  'image-rendering': 'imageRendering',
  'mask-type': 'maskType',
  'paint-order': 'paintOrder',
  'shape-rendering': 'shapeRendering',
  'stop-color': 'stopColor',
  'stop-opacity': 'stopOpacity',
  'stroke-dasharray': 'strokeDasharray',
  'stroke-dashoffset': 'strokeDashoffset',
  'stroke-linecap': 'strokeLinecap',
  'stroke-linejoin': 'strokeLinejoin',
  'stroke-miterlimit': 'strokeMiterlimit',
  'stroke-opacity': 'strokeOpacity',
  'stroke-width': 'strokeWidth',
  'text-anchor': 'textAnchor',
  'text-rendering': 'textRendering',
  'vector-effect': 'vectorEffect',
  'xlink:href': 'xlinkHref',
  'xml:space': 'xmlSpace',
};

/** The fills of the marks that are plain black. */
const DARK_FILLS = new Set(['black', '#000', '#000000', '#26251e', '#26251E']);

/** The name of an attribute in React. */
function attributeName(name) {
  if (name.startsWith('data-') || name.startsWith('aria-')) return name;
  return ATTRIBUTES[name] ?? name;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_ELEMENTS = new Set(
  'circle clipPath defs ellipse g line linearGradient mask path polygon polyline radialGradient rect stop use'.split(
    ' ',
  ),
);
const SVG_ATTRIBUTES = new Set(
  'clip-path clip-rule cx cy d fill fill-opacity fill-rule gradientTransform gradientUnits height href id mask offset opacity points r rx ry stop-color stop-opacity stroke stroke-width transform width x x1 x2 xlink:href y y1 y2'.split(
    ' ',
  ),
);
const PAINT_ATTRIBUTES = new Set(['clip-path', 'fill', 'mask', 'stop-color', 'stroke']);
const JSX_ENTITIES = {
  '&': '&amp;',
  '"': '&quot;',
  '<': '&lt;',
  '>': '&gt;',
  '{': '&#123;',
  '}': '&#125;',
};
const svgWindow = new JSDOM('').window;
const svgParser = new svgWindow.DOMParser();

function escapeAttribute(value) {
  return value.replace(/[&"<>{}]/g, (character) => JSX_ENTITIES[character]);
}

/** Read parsed SVG elements so metadata and comments never enter the JSX. */
function readSource(file) {
  const raw = fs.readFileSync(path.join(sourcesDir, file), 'utf8');
  if (raw.includes('<!DOCTYPE')) throw new Error(`${file} declares a document type`);
  const root = svgParser.parseFromString(raw, 'image/svg+xml').documentElement;
  if (root.namespaceURI !== SVG_NS || root.localName !== 'svg') {
    throw new Error(`${file} is not a valid SVG`);
  }
  const viewBox = root.getAttribute('viewBox');
  if (!viewBox) throw new Error(`${file} has no viewBox`);
  return { viewBox, fill: root.getAttribute('fill'), elements: Array.from(root.children) };
}

/** Prefix IDs and references to keep the generated icons independent. */
function svgValue(name, value, prefix, mono) {
  if (name === 'id') {
    if (!/^[\w.-]+$/.test(value)) throw new Error(`Unsupported SVG id: ${value}`);
    return `${prefix}-${value}`;
  }
  if (name === 'href' || name === 'xlink:href') {
    if (!/^#[\w.-]+$/.test(value)) throw new Error('SVG links must be local fragments');
    return `#${prefix}-${value.slice(1)}`;
  }
  if (PAINT_ATTRIBUTES.has(name)) {
    const reference = /^url\(#([\w.-]+)\)$/.exec(value);
    if (reference) return `url(#${prefix}-${reference[1]})`;
    if (!/^(?:#[\da-fA-F]{3,8}|[A-Za-z]+)$/.test(value)) {
      throw new Error(`Unsupported SVG paint value: ${value}`);
    }
    if (mono && name === 'fill' && DARK_FILLS.has(value)) return 'currentColor';
  }
  return value;
}

function toJsx(element, prefix, options) {
  const tag = element.localName;
  if (tag === 'title' || tag === 'desc' || tag === 'metadata') return '';
  if (element.namespaceURI !== SVG_NS || !SVG_ELEMENTS.has(tag)) {
    throw new Error(`Unsupported SVG element: ${tag}`);
  }
  const attributes = Array.from(element.attributes, ({ name, value }) => {
    if (!SVG_ATTRIBUTES.has(name)) throw new Error(`Unsupported SVG attribute: ${name}`);
    return ` ${attributeName(name)}="${escapeAttribute(svgValue(name, value, prefix, options.mono))}"`;
  }).join('');
  const children = Array.from(element.children, (child) => toJsx(child, prefix, options)).join(
    '\n',
  );
  return children ? `<${tag}${attributes}>${children}</${tag}>` : `<${tag}${attributes} />`;
}

/** The name of a key in an object literal. */
function keyName(key) {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? key : `'${key}'`;
}

/** The component of a mark. */
function component(key, mark, options) {
  const prefix = `dd-${key}`;
  const fill = options.fill ?? (options.mono ? 'currentColor' : mark.fill);
  const fillAttribute = fill
    ? `\n      fill="${escapeAttribute(svgValue('fill', fill, prefix, false))}"`
    : '';
  return `  ${keyName(key)}: ({ size = 14, className }) => (
    <svg
      width={size}
      height={size}
      viewBox="${escapeAttribute(mark.viewBox)}"${fillAttribute}
      className={markClass(className)}
      aria-hidden="true"
      focusable="false"
    >
${mark.elements.map((element) => toJsx(element, prefix, options)).join('\n')}
    </svg>
  ),`;
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const icons = Object.entries(manifest.icons).map(([key, entry]) => {
  const mark = readSource(entry.file);
  return { key, entry, mark, options: { mono: Boolean(entry.mono), fill: entry.fill } };
});

const sources = icons
  .map(
    (icon) =>
      ` * ${icon.entry.label} — ${icon.entry.owner}, ${icon.entry.license}\n *   ${icon.entry.source}`,
  )
  .join('\n');

const editors = Object.entries(manifest.editors)
  .map(([id, key]) => `  ${keyName(id)}: '${key}',`)
  .join('\n');

const output = `/**
 * The marks of the editors.
 *
 * Every editor has its own mark, so the list of the editors reads at a glance
 * instead of a row of the same code icon. The marks are the ones of the
 * products themselves:
 *
${sources}
 *
 * The marks of the JetBrains products come from the brand of JetBrains, which
 * allows them to be used to point at the products; the others come from the
 * repositories of their projects.
 *
 * This file is written by scripts/icons/generate.mjs. Change the sources or
 * the list of the editors there, and run it again.
 */
import { IconCode } from '@tabler/icons-react';
import type { ReactElement } from 'react';

type IconProps = { size?: number; className?: string };

/** The class of a mark. */
function markClass(className?: string): string {
  return className ? \`dd-editor-icon \${className}\` : 'dd-editor-icon';
}

/** The marks, by the name of the file they come from. */
const ICONS: Record<string, (props: IconProps) => ReactElement> = {
${icons.map((icon) => component(icon.key, icon.mark, icon.options)).join('\n')}
};

/** The mark of an editor, by the id the backend gives the editor. */
const EDITOR_ICONS: Record<string, string> = {
${editors}
};

/**
 * The mark of an editor.
 *
 * An editor without a mark of its own gets the code icon of the app, so the
 * list never has a gap in it.
 */
export function EditorIcon({
  id,
  size = 14,
  className,
}: {
  id: string;
  size?: number;
  className?: string;
}) {
  const key = EDITOR_ICONS[id];
  const Icon = key ? ICONS[key] : undefined;
  if (!Icon) return <IconCode size={size} className={markClass(className)} />;
  return <Icon size={size} className={className} />;
}
`;

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
// The file is written the way Prettier wants it, so the check of the project
// passes on a file that is written by a script.
const options = await resolveConfig(outputPath);
const written = await format(output, { ...options, filepath: outputPath });
fs.writeFileSync(outputPath, written);
svgWindow.close();
console.log(
  `wrote ${outputPath} (${icons.length} marks, ${Object.keys(manifest.editors).length} editors)`,
);
