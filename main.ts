// Token Radar 2: the token-radar-01 entry (Node 22, standard library only).
//
// The program reads the sealed snapshot from /input/snapshot.json (or --input
// <file|dir>), scores every pre-token protocol with the radar-3 model in
// lib/model.ts (implied value = TVL x category FDV/TVL multiple x launch
// odds x momentum), writes the ranked board to /output/board.json, and
// copies this repository's dashboard/ and screenshots/ to /output. Last, it
// writes /output/dossier.json with the vendored make.fun library.
//
// The dashboard is a static page, no framework and no network:
// dashboard/index.html, dashboard/app.css and dashboard/app.js read
// /output/data.js, which this program writes from the same board.
//
// The program is deterministic: the same snapshot always writes the same
// bytes, so the grader's two runs agree.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBoard, dataScript, parseSnapshot } from './lib/model.ts';
import { farmSteps } from './lib/farm.ts';
import { buildDossier, canonicalJson } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

function snapshotPath(): string {
  const input = arg('input', '/input/snapshot.json');
  if (existsSync(input) && statSync(input).isDirectory()) return join(input, 'snapshot.json');
  return input;
}

function copyTree(src: string, dest: string): void {
  mkdirSync(dest, { recursive: true });
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const from = join(src, entry.name);
    const to = join(dest, entry.name);
    if (entry.isDirectory()) copyTree(from, to);
    else if (entry.isFile()) copyFileSync(from, to);
  }
}

function main(): void {
  const inputFile = snapshotPath();
  if (!existsSync(inputFile)) {
    process.stderr.write(`token radar 2: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
    process.exitCode = 1;
    return;
  }
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const snapshot = parseSnapshot(JSON.parse(readFileSync(inputFile, 'utf8')));
  const { rows, stats } = buildBoard(snapshot, farmSteps);

  mkdirSync(outDir, { recursive: true });
  mkdirSync(join(outDir, 'dashboard'), { recursive: true });
  mkdirSync(join(outDir, 'screenshots'), { recursive: true });

  writeFileSync(join(outDir, 'board.json'), `${canonicalJson({ rows })}\n`, 'utf8');
  writeFileSync(join(outDir, 'data.js'), dataScript(rows, stats, snapshot.source), 'utf8');
  copyTree(join(here, 'dashboard'), join(outDir, 'dashboard'));
  copyTree(join(here, 'screenshots'), join(outDir, 'screenshots'));

  const dossier = buildDossier(outDir, { text_max_bytes: 65536 });
  writeFileSync(join(outDir, 'dossier.json'), dossier);

  const boardBytes = statSync(join(outDir, 'board.json')).size;
  process.stdout.write(
    `token radar 2: ${rows.length} rows (${stats.watchlist} watchlist + ${stats.rising} rising), ` +
      `top implied ${stats.top_implied_usd}, board ${boardBytes} bytes, dossier ${dossier.length} bytes\n`,
  );
}

main();
