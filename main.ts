// Token Launch Radar (radar-4): read the sealed snapshot, fit the model, write the
// ranked board, the dashboard data, and the judge's dossier.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|directory>
//
// Node 22, standard library only. The scorer rebuilds dossier.json from /output
// with the vendored library and compares bytes, so this program writes it last.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps: the text cap shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

const top = board[0]!;
const topEv = [...board].sort((a, b) => b.expected_value_usd - a.expected_value_usd)[0]!;
const v = radar.validation;
const fmt = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows ranked (${radar.audit.live} live set aside, ${radar.audit.excluded} excluded)\n` +
    `token radar: curve log(mcap) = ${radar.curve.intercept} + ${radar.curve.slope} * (log(TVL) - ${radar.curve.center}) + ${radar.curve.quad} * (log(TVL) - ${radar.curve.center})^2, R2 ${radar.curve.r2}, n=${radar.curve.n}\n` +
    `token radar: held-out median fold error: quadratic walk-forward ${v.curve_quadratic.walk_forward} / LOO ${v.curve_quadratic.loo}; linear curve ${v.curve.walk_forward} / ${v.curve.loo}; flat median ${v.flat_median.walk_forward} / ${v.flat_median.loo}; placebo ${v.placebo_noise.walk_forward} / ${v.placebo_noise.loo}\n` +
    `token radar: total implied ${fmt(radar.total_implied_usd)}, total expected ${fmt(radar.total_expected_usd)}\n` +
    `token radar: top by implied #1 ${top.slug} ${fmt(top.implied_value_usd)}; top by expected value #${topEv.ev_rank} ${topEv.slug} ${fmt(topEv.expected_value_usd)} (odds ${topEv.token_odds})\n` +
    `token radar: verdicts FARM ${board.filter((r) => r.verdict === 'FARM').length}, THIN ${board.filter((r) => r.verdict === 'THIN').length}, SKIP ${board.filter((r) => r.verdict === 'SKIP').length}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')}, ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
