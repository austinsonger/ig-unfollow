/**
 * Builds instagram-unfollower.min.js — a single-line, copy-paste-able console
 * script. Run: node build.mjs
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync, readFileSync } from 'node:fs';

const SRC = 'instagram-unfollower.js';
const OUT = 'instagram-unfollower.min.js';
const BANNER = '/* Instagram Bulk Unfollower - minified copy-paste console script */';

const minified = execFileSync(
  'esbuild',
  [SRC, '--minify', '--target=es2020', '--charset=utf8', '--log-level=warning'],
  { encoding: 'utf8' }
);

// esbuild emits the whole program on one line, so any newline left in the
// output sits inside a template literal — here, the CSS block in createStyles()
// and the markup in buildUI(). Neither is whitespace-sensitive, so collapsing
// them keeps the file to the single line the console paste flow expects.
const oneLine = minified.replace(/\s*\n\s*/g, ' ').trim();

writeFileSync(OUT, `${BANNER}\n${oneLine}\n`);

const bytes = readFileSync(OUT).length;
const lines = readFileSync(OUT, 'utf8').trimEnd().split('\n').length;
console.log(`${OUT}: ${bytes} bytes, ${lines} lines`);
