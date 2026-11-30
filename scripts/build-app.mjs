import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, parse, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const env = { ...process.env };
const flagSeparator = '\u001f';
const flags = env.CARGO_ENCODED_RUSTFLAGS
  ? env.CARGO_ENCODED_RUSTFLAGS.split(flagSeparator)
  : (env.RUSTFLAGS ?? '').split(/\s+/).filter(Boolean);

const home = homedir();
const remaps = new Map();
for (const [source, replacement] of [
  [home, '/build-home'],
  [env.CARGO_HOME || join(home, '.cargo'), '/cargo'],
  [env.RUSTUP_HOME || join(home, '.rustup'), '/rustup'],
  [root, '/dirdeck'],
]) {
  const path = resolve(source);
  if (path === parse(path).root) continue;
  const variants = [path];
  try {
    variants.push(realpathSync.native(path));
  } catch {
    // The toolchain home may be created when Cargo first runs.
  }
  for (const variant of variants) {
    remaps.set(variant + sep, replacement + '/');
    if (sep === '\\') remaps.set(variant.replaceAll('\\', '/') + '/', replacement + '/');
  }
}

for (const [from, to] of remaps) flags.push(`--remap-path-prefix=${from}=${to}`);

// cargo-xwin can combine plain RUSTFLAGS with its own linker flags.
if (!env.CARGO_ENCODED_RUSTFLAGS && flags.every((flag) => !/\s/.test(flag))) {
  delete env.CARGO_ENCODED_RUSTFLAGS;
  env.RUSTFLAGS = flags.join(' ');
} else {
  env.CARGO_ENCODED_RUSTFLAGS = flags.join(flagSeparator);
}

const require = createRequire(import.meta.url);
const cli = require.resolve('@tauri-apps/cli/tauri.js');
const result = spawnSync(process.execPath, [cli, 'build', ...process.argv.slice(2)], {
  cwd: root,
  env,
  stdio: 'inherit',
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
