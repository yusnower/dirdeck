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

/**
 * The parts of a mark.
 *
 * The title is dropped, because the mark is decoration: the name of the
 * editor is written next to it.
 */
function readSource(file) {
  const raw = fs.readFileSync(path.join(sourcesDir, file), 'utf8');
  const withoutProlog = raw
    .replace(/<\?xml[\s\S]*?\?>/g, '')
    .replace(/<!DOCTYPE[\s\S]*?>/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<title>[\s\S]*?<\/title>/g, '');
  const open = withoutProlog.match(/<svg\b([^>]*)>/);
  if (!open) throw new Error(`${file} is not an svg`);
  const start = withoutProlog.indexOf('>', withoutProlog.indexOf('<svg'));
  const body = withoutProlog.slice(start + 1, withoutProlog.lastIndexOf('</svg>'));
  const viewBox = open[1].match(/viewBox="([^"]*)"/);
  if (!viewBox) throw new Error(`${file} has no viewBox`);
  const fill = open[1].match(/\sfill="([^"]*)"/);
  return { viewBox: viewBox[1], fill: fill ? fill[1] : undefined, body };
}

/**
 * The body of a mark, as React wants it.
 *
 * Every name of an id is prefixed, because the ids of two marks that stand on
 * the same page would otherwise point at the same gradient.
 */
function toJsx(body, prefix, options) {
  const namespaced = body
    .replace(/id="([^"]+)"/g, (_match, id) => `id="${prefix}-${id}"`)
    .replace(/url\(#([^)]+)\)/g, (_match, id) => `url(#${prefix}-${id})`)
    .replace(/(xlink:href|href)="#([^"]+)"/g, (_match, attr, id) => `${attr}="#${prefix}-${id}"`);

  return namespaced.replace(/<([a-zA-Z][\w:-]*)((?:\s+[\w:-]+\s*=\s*"[^"]*")*)\s*(\/?)>/g, (match, tag, attributes, closing) => {
    const converted = attributes.replace(/([\w:-]+)\s*=\s*"([^"]*)"/g, (_m, name, value) => {
      const next = attributeName(name);
      let text = value;
      if (options.mono && next === 'fill' && DARK_FILLS.has(text)) text = 'currentColor';
      return `${next}="${text}"`;
    });
    return `<${tag}${converted}${closing ? ' /' : ''}>`;
  });
}

/** The name of a key in an object literal. */
function keyName(key) {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? key : `'${key}'`;
}

/** The component of a mark. */
function component(key, mark, options) {
  const fill = options.fill ?? (options.mono ? 'currentColor' : mark.fill);
  const fillAttribute = fill ? `\n      fill="${fill}"` : '';
  return `  ${keyName(key)}: ({ size = 14, className }) => (
    <svg
      width={size}
      height={size}
      viewBox="${mark.viewBox}"${fillAttribute}
      className={markClass(className)}
      aria-hidden="true"
      focusable="false"
    >
${toJsx(mark.body, `dd-${key}`, options)}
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
console.log(`wrote ${outputPath} (${icons.length} marks, ${Object.keys(manifest.editors).length} editors)`);
