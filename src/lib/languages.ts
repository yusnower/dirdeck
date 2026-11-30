/** The scope of every language the app can highlight. */
const SCOPES = {
  c: 'source.c',
  cpp: 'source.cpp',
  csharp: 'source.cs',
  css: 'source.css',
  diff: 'source.diff',
  dockerfile: 'source.dockerfile',
  go: 'source.go',
  ini: 'source.ini',
  java: 'source.java',
  javascript: 'source.js',
  json: 'source.json.comments',
  makefile: 'source.makefile',
  markdown: 'text.html.markdown',
  php: 'source.php',
  python: 'source.python',
  ruby: 'source.ruby',
  rust: 'source.rust',
  shell: 'source.shell',
  sql: 'source.sql',
  swift: 'source.swift',
  typescript: 'source.ts',
  tsx: 'source.tsx',
  xml: 'text.xml',
  yaml: 'source.yaml',
} as const;

/** The scope of every language, and the label the viewer shows. */
const LANGUAGES: Record<string, { scope: string; label: string }> = {
  c: { scope: SCOPES.c, label: 'C' },
  cpp: { scope: SCOPES.cpp, label: 'C++' },
  csharp: { scope: SCOPES.csharp, label: 'C#' },
  css: { scope: SCOPES.css, label: 'CSS' },
  diff: { scope: SCOPES.diff, label: 'Diff' },
  dockerfile: { scope: SCOPES.dockerfile, label: 'Dockerfile' },
  go: { scope: SCOPES.go, label: 'Go' },
  ini: { scope: SCOPES.ini, label: 'TOML / INI' },
  java: { scope: SCOPES.java, label: 'Java' },
  kotlin: { scope: SCOPES.java, label: 'Kotlin' },
  javascript: { scope: SCOPES.javascript, label: 'JavaScript' },
  json: { scope: SCOPES.json, label: 'JSON' },
  makefile: { scope: SCOPES.makefile, label: 'Makefile' },
  markdown: { scope: SCOPES.markdown, label: 'Markdown' },
  php: { scope: SCOPES.php, label: 'PHP' },
  python: { scope: SCOPES.python, label: 'Python' },
  ruby: { scope: SCOPES.ruby, label: 'Ruby' },
  rust: { scope: SCOPES.rust, label: 'Rust' },
  shell: { scope: SCOPES.shell, label: 'Shell' },
  sql: { scope: SCOPES.sql, label: 'SQL' },
  swift: { scope: SCOPES.swift, label: 'Swift' },
  typescript: { scope: SCOPES.typescript, label: 'TypeScript' },
  tsx: { scope: SCOPES.tsx, label: 'TSX' },
  xml: { scope: SCOPES.xml, label: 'XML' },
  yaml: { scope: SCOPES.yaml, label: 'YAML' },
};

const EXTENSIONS: Record<string, string> = {
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'tsx',
  mts: 'typescript',
  cts: 'typescript',
  json: 'json',
  jsonc: 'json',
  json5: 'json',
  html: 'xml',
  htm: 'xml',
  xml: 'xml',
  svg: 'xml',
  vue: 'xml',
  svelte: 'xml',
  astro: 'xml',
  css: 'css',
  scss: 'css',
  sass: 'css',
  less: 'css',
  md: 'markdown',
  mdx: 'markdown',
  markdown: 'markdown',
  rs: 'rust',
  go: 'go',
  py: 'python',
  pyw: 'python',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  c: 'c',
  h: 'c',
  cc: 'cpp',
  cpp: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hh: 'cpp',
  cs: 'csharp',
  rb: 'ruby',
  php: 'php',
  swift: 'swift',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  fish: 'shell',
  bats: 'shell',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'ini',
  ini: 'ini',
  conf: 'ini',
  cfg: 'ini',
  properties: 'ini',
  sql: 'sql',
  dockerfile: 'dockerfile',
  makefile: 'makefile',
  diff: 'diff',
  patch: 'diff',
};

const SPECIAL_FILES: Record<string, string> = {
  dockerfile: 'dockerfile',
  makefile: 'makefile',
  gnumakefile: 'makefile',
  gemfile: 'ruby',
  rakefile: 'ruby',
  'package.json': 'json',
  'tsconfig.json': 'json',
  'composer.json': 'json',
  'cargo.toml': 'ini',
  '.npmrc': 'ini',
  '.env': 'ini',
  '.env.local': 'ini',
};

/** The scope of a Markdown fence, and the language it is written in. */
const FENCE_ALIASES: Record<string, string> = {
  js: 'javascript',
  javascript: 'javascript',
  node: 'javascript',
  ts: 'typescript',
  typescript: 'typescript',
  tsx: 'tsx',
  jsx: 'javascript',
  json: 'json',
  jsonc: 'json',
  html: 'xml',
  xml: 'xml',
  svg: 'xml',
  css: 'css',
  scss: 'css',
  sass: 'css',
  less: 'css',
  md: 'markdown',
  markdown: 'markdown',
  yaml: 'yaml',
  yml: 'yaml',
  sh: 'shell',
  bash: 'shell',
  shell: 'shell',
  zsh: 'shell',
  console: 'shell',
  py: 'python',
  python: 'python',
  rs: 'rust',
  rust: 'rust',
  go: 'go',
  golang: 'go',
  java: 'java',
  kt: 'kotlin',
  kotlin: 'kotlin',
  c: 'c',
  cpp: 'cpp',
  'c++': 'cpp',
  cs: 'csharp',
  csharp: 'csharp',
  rb: 'ruby',
  ruby: 'ruby',
  php: 'php',
  swift: 'swift',
  sql: 'sql',
  dockerfile: 'dockerfile',
  makefile: 'makefile',
  make: 'makefile',
  diff: 'diff',
  patch: 'diff',
  ini: 'ini',
  toml: 'ini',
};

/**
 * The scope of a fenced Markdown block.
 *
 * Returns `null` for anything unknown, which makes the block render as
 * escaped plain text.
 */
export function resolveLanguageId(alias: string | null | undefined): string | null {
  if (!alias) return null;
  const normalized = alias.trim().toLowerCase();
  if (!normalized) return null;
  const language = FENCE_ALIASES[normalized];
  return language ? LANGUAGES[language].scope : null;
}

export interface LanguageInfo {
  /** The TextMate scope of the file, or `null` for plain text. */
  id: string | null;
  label: string;
}

export function languageForPath(path: string): LanguageInfo {
  const name = path.split(/[\\/]/).pop()?.toLowerCase() ?? '';
  const special = SPECIAL_FILES[name];
  if (special) {
    return { id: LANGUAGES[special].scope, label: LANGUAGES[special].label };
  }
  const index = name.lastIndexOf('.');
  const extension = index > 0 ? name.slice(index + 1) : name;
  const language = EXTENSIONS[extension];
  if (language) {
    return { id: LANGUAGES[language].scope, label: LANGUAGES[language].label };
  }
  return { id: null, label: 'Plain text' };
}

/**
 * The language of a file, under the name VS Code uses.
 *
 * The icon themes map their icons by language as well as by extension.
 */
export function languageIdForPath(path: string): string | null {
  const name = path.split(/[\\/]/).pop()?.toLowerCase() ?? '';
  const special = SPECIAL_FILES[name];
  if (special) return special;
  const index = name.lastIndexOf('.');
  const extension = index > 0 ? name.slice(index + 1) : name;
  return EXTENSIONS[extension] ?? null;
}
