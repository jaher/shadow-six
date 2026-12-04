#!/usr/bin/env node
/**
 * @renumber-skip (this file holds the mapping itself: the renumbering never rewrites it)
 *
 * Renumber the BEL missions so that their ids follow the campaign order (2026-12-04, user: "Needs rename, its not m21
 * anymore" / "And all m15+ ones too, rename"). Paris Burning, our own mission, plays 15th (22 August 1944), so:
 *
 *   old id → new id
 *   m21    → m15   Paris Burning
 *   m15    → m16   The End of the Butcher
 *   m16    → m17   Stop Wildfire
 *   m17    → m18   Before Dawn
 *   m18    → m19   The Force of Circumstance
 *   m19    → m20   Frustrate Retaliation
 *   m20    → m21   Operation Valhalla
 *   (m00–m14, b00 and LIGHTS OUT e01–e08 keep their ids)
 *
 * What it rewrites (docs/MISSION-IDS.md):
 *   - paths: every tracked file whose path has one of those ids as a token (src/missions/m15_the_end_of_the_butcher.js,
 *     src/missions/scripts/m17-art.js, assets/audio/narration/m20/…, tests/edges-void-m15.test.mjs, …) is moved with
 *     `git mv`, in two phases through temporary names, so m15 → m16 never meets the m16 still there;
 *   - content: in every tracked text file, the mission ids and the names built from them (`'m21'`, `m15:`,
 *     `m20MinRank`, `_m21Charges`, `buildM17Art`, `M20_DRESSING`, "M15's canal", `scripts/m17-art.js`, …) in ONE
 *     regex pass per line (each match is mapped once from the original text: no cascade);
 *   - kept as they are: binary files; vendor/, node_modules/; assets/ except its docs (*.md) and the narration
 *     manifest (asset bytes never change); docs/PROGRESS.md and docs/RESUME.md (dated history keeps the ids it had);
 *     any file carrying the marker `@renumber-skip`; a line carrying `renumber:keep`; base64 / data runs; SVG path data
 *     (`d="M16 12v10"`); git branch names (sol/m20-v2, art2/m16, perf/m19, fix/…, feat/…) and the paths of other
 *     checkouts (commandos-wt-m20sol, commandos-shots/m21/…) and research sources (eggie/m15.txt);
 *   - the navcache JSONs (tools/solutions/navcache/<id>.json: base64 grids) only get their `"mission"` header field.
 *
 * Usage (run from anywhere; the checkout is --root, else the git top level of the current directory):
 *   node tools/dev/renumber-bel-missions.mjs --adopt [--ref=master] [--no-untracked]
 *       THE WAY FOR A BRANCH that forked before the renumbering (clean worktree, on the branch): merges `ref` as it was
 *       just before the renumbering if the branch is older, then records the renumbering as a merge of the renumbering
 *       commit (trailer "Renumber-Bel-Missions: 2/2") whose tree is this branch renumbered by the script (and its local
 *       navcache files renamed). Then `git merge master` merges file by file under the new names. A plain merge cannot:
 *       the old and new names are mostly the same set, so git would pair m16.solution.mjs (now The End of the Butcher)
 *       with the old m16.solution.mjs (Stop Wildfire) as one modified file.
 *   node tools/dev/renumber-bel-missions.mjs [--root=<checkout>] [--commit] [--dry-run] [--diff] [--untracked] [--force]
 *       renumber a whole checkout (tracked files; commit or stash your work first). Idempotent: a checkout that has
 *       src/missions/m15_paris_burning.js is already renumbered and is left alone; one left between the phases
 *       (<path>.renumber-tmp files) is finished. --commit commits each phase (old names → <path>.renumber-tmp, then →
 *       new names + content: two commits git can follow file by file); without it both phases are staged together.
 *       --untracked also renames the local untracked navcache files (tools/solutions/navcache/m21.json → m15.json, …).
 *       --dry-run prints the plan (with --diff, every changed line) and touches nothing.
 *   node tools/dev/renumber-bel-missions.mjs --patch=<in.patch> [--out=<out.patch>] [--root=<checkout>]
 *       rewrite a patch / `git format-patch` mailbox made on the OLD ids (paths and +/-/context lines) so it applies to
 *       a renumbered tree (e.g. public commits made on the old ids: format-patch → this → git am -3).
 *   node tools/dev/renumber-bel-missions.mjs --text <file>…
 *       rewrite the content of these files only (no renames, no checks): a file brought in later on the old ids.
 *
 * docs/MISSION-IDS.md has the table and the steps for other branches.
 * @module tools/dev/renumber-bel-missions
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync, readdirSync, rmdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** old id → new id (the 2026-12-04 renumbering). */
export const RENUMBER = Object.freeze({ m21: 'm15', m15: 'm16', m16: 'm17', m17: 'm18', m18: 'm19', m19: 'm20', m20: 'm21' });

const NUM = Object.fromEntries(Object.entries(RENUMBER).map(([a, b]) => [a.slice(1), b.slice(1)]));

/** A checkout that has the first file and not the second is on the old ids. */
export const OLD_SENTINEL = 'src/missions/m21_paris_burning.js';
export const NEW_SENTINEL = 'src/missions/m15_paris_burning.js';

// ------------------------------------------------------------------------------------------------ paths

const PATH_TOKEN = /(?<![A-Za-z0-9])m(1[5-9]|2[01])(?![0-9])/g;

/** The new path of a file (unchanged when it names none of the seven ids). */
export function mapPath(p) {
  return p.replace(PATH_TOKEN, (_, n) => `m${NUM[n]}`);
}

// ------------------------------------------------------------------------------------------------ content

/** Files whose content is never rewritten (path patterns, '/'-separated, relative to the checkout). */
const SKIP_CONTENT = [
  /^vendor\//, /(^|\/)node_modules\//, /(^|\/)package-lock\.json$/,
  /^docs\/PROGRESS\.md$/, /^docs\/RESUME\.md$/, // dated history keeps the ids it had then
  /^assets\/(?!.*\.md$)(?!audio\/narration\/manifest\.json$)/, // asset bytes; only its docs and the narration index
];
const NAVCACHE = /^tools\/solutions\/navcache\/[^/]+\.json$/;

/** One regex for a mission token: a lower-case id (`m15`, `_m21Charges`, `m19Sim`) or an upper-case one (`M15`,
 * `buildM17Art`, `M20_DRESSING`). Lower case: no letter / digit / $ before; upper case: no capital / digit / $ before
 * (camelCase `meetsM20Gate` is a name built on the id). Never a digit after (m150, M210). */
const TOKEN = /(?<![A-Za-z0-9$])m(1[5-9]|2[01])(?![0-9])|(?<![A-Z0-9$])M(1[5-9]|2[01])(?![0-9])/g;

/** Contexts before a token that keep it: git branch names and other checkouts / research sources by their own names. */
const KEEP_BEFORE = /(?:(?<![A-Za-z0-9_.-])(?:sol|art2|perf|fix|feat|chore|tool|merge)\/|commandos-wt-|commandos-shots\/(?:[A-Za-z0-9_.-]+\/)*|eggie\/)$/;
const SVG_LINE = /\bd=["'`]|<path\b|Path2D\(|\bpath\(["'`]/;
const B64 = /[A-Za-z0-9+/=]/;

/** Rewrite one line (no newline in it). */
export function mapLine(line) {
  if (line.includes('renumber:keep')) return line;
  const svg = SVG_LINE.test(line);
  return line.replace(TOKEN, (tok, lo, up, at) => {
    const n = lo ?? up;
    // a base64 / data run (navcache grids, inline images, WASM): a run of 64+ base64 characters around the token
    let a = at, b = at + tok.length;
    while (a > 0 && B64.test(line[a - 1])) a--;
    while (b < line.length && B64.test(line[b])) b++;
    if (b - a >= 64) return tok;
    // SVG path data: a move-to with its coordinates (M16 12, m15-2, M17.5)
    if (svg && /^(?:[ ,]?-?\d|\.\d)/.test(line.slice(at + tok.length))) return tok;
    if (KEEP_BEFORE.test(line.slice(Math.max(0, at - 80), at))) return tok;
    return `${tok[0]}${NUM[n]}`;
  });
}

/** Rewrite a file's text (line by line; line endings kept). */
export function mapText(text) {
  if (text.includes('@renumber-skip')) return text;
  return text.split(/(\r?\n)/).map((s, i) => (i % 2 ? s : mapLine(s))).join('');
}

/** Rewrite the content of the file at checkout-relative `rel` (null: leave it as it is). */
export function mapFileContent(rel, buf) {
  if (SKIP_CONTENT.some((re) => re.test(rel))) return null;
  if (buf.includes(0)) return null; // binary
  const text = buf.toString('utf8');
  if (NAVCACHE.test(rel)) {
    const m = /^\{"mission":"(m\d\d)"/.exec(text);
    return m && RENUMBER[m[1]] ? `{"mission":"${RENUMBER[m[1]]}"${text.slice(m[0].length)}` : null;
  }
  const out = mapText(text);
  return out === text ? null : out;
}

// ------------------------------------------------------------------------------------------------ patches

/** Rewrite a patch / mailbox made on the old ids: the file paths and the diff lines (+, -, context). */
export function mapPatch(text, { skipFile = () => false } = {}) {
  const lines = text.split('\n');
  let file = null, binary = false, inDiff = false;
  return lines.map((l) => {
    const dg = /^diff --git a\/(.*) b\/(.*)$/.exec(l);
    if (dg) { file = dg[2]; binary = false; inDiff = true; return `diff --git a/${mapPath(dg[1])} b/${mapPath(dg[2])}`; }
    if (!inDiff) return l; // the mail header / commit message: history, left alone
    if (/^(?:---|\+\+\+) (?:a|b)\//.test(l)) return l.slice(0, 6) + mapPath(l.slice(6));
    if (/^(?:rename|copy) (?:from|to) /.test(l)) { const k = l.indexOf(' ', l.indexOf(' ') + 1) + 1; return l.slice(0, k) + mapPath(l.slice(k)); }
    if (/^GIT binary patch/.test(l)) { binary = true; return l; }
    if (/^-- $/.test(l)) { inDiff = false; return l; } // mailbox signature
    if (/^From [0-9a-f]{40} /.test(l)) { inDiff = false; file = null; return l; }
    if (binary || !file) return l;
    if (/^[ +-]/.test(l) && !/^(?:---|\+\+\+) /.test(l)) {
      const rel = mapPath(file);
      if (SKIP_CONTENT.some((re) => re.test(rel)) || NAVCACHE.test(rel) || skipFile(rel)) return l;
      return l[0] + mapLine(l.slice(1));
    }
    return l;
  }).join('\n');
}

// ------------------------------------------------------------------------------------------------ tree

const git = (root, ...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
const TMP = '.renumber-tmp';
/** The trailer of the commit that finishes the renumbering (its tree is the script's output); --adopt finds it by it. */
export const TRAILER = 'Renumber-Bel-Missions: 2/2';

function removeEmptyDirs(root, rels) {
  const dirs = [...new Set(rels.map((r) => dirname(r)))].sort((a, b) => b.length - a.length);
  for (let d of dirs) {
    while (d && d !== '.') {
      const abs = join(root, d);
      try { if (existsSync(abs) && statSync(abs).isDirectory() && readdirSync(abs).length === 0) rmdirSync(abs); else break; } catch { break; }
      d = dirname(d);
    }
  }
}

/** Which ids a checkout is on: 'old', 'new', 'tmp' (between the two phases) or 'unknown'. */
export function treeState(root) {
  const has = (p) => existsSync(join(root, p));
  if (has(OLD_SENTINEL + TMP)) return 'tmp';
  const o = has(OLD_SENTINEL), n = has(NEW_SENTINEL);
  return o && !n ? 'old' : n && !o ? 'new' : 'unknown';
}

const commitMsg = (phase) => phase === 1
  ? 'Renumber BEL mission ids (1/2): the seven missions\' files to temporary names\n\nPhase 1 of tools/dev/renumber-bel-missions.mjs: every tracked file named by m15-m21 moves to <path>.renumber-tmp\n(content unchanged), so the next commit can give each its new name with no name in use (git follows the renames).\nThis intermediate tree does not run.'
  : `Renumber BEL mission ids (2/2): ids follow the campaign order\n\nm21 -> m15 Paris Burning, m15 -> m16 The End of the Butcher, m16 -> m17 Stop Wildfire, m17 -> m18 Before Dawn,\nm18 -> m19 The Force of Circumstance, m19 -> m20 Frustrate Retaliation, m20 -> m21 Operation Valhalla.\nThe pure output of tools/dev/renumber-bel-missions.mjs (temporary names -> new names, ids in content); hand-made\nchanges come in later commits. Branches that forked before this adopt it with the script's --adopt (docs/MISSION-IDS.md).\n\n${TRAILER}`;

/**
 * Plan (and unless dry, apply) the renumbering of a checkout. `commit`: commit each phase (the two-commit history
 * that git can follow); else both phases are applied and staged, uncommitted.
 */
export function renumberTree(root, { dry = false, untracked = false, force = false, diff = false, commit = false, log = console.log } = {}) {
  const state = treeState(root);
  if (state === 'new' && !force) { log(`already renumbered (${NEW_SENTINEL} exists): nothing to do`); return { renames: [], edits: [] }; }
  if (state === 'unknown' && !force) throw new Error(`cannot tell the ids of ${root}: ${OLD_SENTINEL} / ${NEW_SENTINEL} (--force to run anyway)`);
  const files = git(root, 'ls-files', '-z').split('\0').filter(Boolean);
  const tracked = new Set(files);
  const orig = (p) => (p.endsWith(TMP) ? p.slice(0, -TMP.length) : p);
  // [current path, original (old) path, new path]
  const renames = files.map((p) => [p, orig(p), mapPath(orig(p))]).filter(([p, o, n]) => p !== n && (p.endsWith(TMP) || o !== n));
  const extra = [];
  if (untracked) {
    const dir = join(root, 'tools/solutions/navcache');
    if (existsSync(dir)) {
      for (const f of readdirSync(dir)) {
        const rel = `tools/solutions/navcache/${f}`;
        if (!tracked.has(rel) && mapPath(orig(rel)) !== orig(rel)) extra.push([rel, orig(rel), mapPath(orig(rel))]);
      }
    }
  }
  // content edits, keyed by the file's NEW path (the path rules see where it will live)
  const edits = [];
  for (const p of files) {
    const abs = join(root, p);
    if (!existsSync(abs) || !statSync(abs).isFile()) continue;
    const to = mapPath(orig(p));
    const buf = readFileSync(abs);
    const out = mapFileContent(to, buf);
    if (out != null) edits.push({ from: p, to, out, before: buf.toString('utf8') });
  }
  for (const [p, , to] of extra) {
    const out = mapFileContent(to, readFileSync(join(root, p)));
    if (out != null) edits.push({ from: p, to, out, before: null, untracked: true });
  }
  log(`${renames.length} tracked file(s) to move${extra.length ? `, ${extra.length} untracked` : ''}; ${edits.length} file(s) to rewrite`);
  if (dry) {
    for (const [p, , n] of [...renames, ...extra]) log(`  mv ${p} -> ${n}`);
    for (const e of edits) {
      if (!diff || e.before == null) { log(`  edit ${e.to}`); continue; }
      const A = e.before.split('\n'), B = e.out.split('\n');
      log(`--- ${e.from}\n+++ ${e.to}`);
      for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) log(`@${i + 1}\n- ${A[i]}\n+ ${B[i]}`);
    }
    return { renames, edits, extra };
  }
  // phase 1: every file to a temporary name next to it (content unchanged)
  const toTmp = renames.filter(([p]) => !p.endsWith(TMP));
  for (const [p] of toTmp) git(root, 'mv', '-k', p, p + TMP);
  for (const [p] of extra.filter(([q]) => !q.endsWith(TMP))) renameSync(join(root, p), join(root, p + TMP));
  removeEmptyDirs(root, toTmp.map(([p]) => p));
  if (commit && toTmp.length) git(root, 'commit', '-q', '--no-verify', '-m', commitMsg(1));
  // phase 2: to the new names (no name in use any more), then the content
  for (const [p, o, n] of renames) { mkdirSync(dirname(join(root, n)), { recursive: true }); git(root, 'mv', p.endsWith(TMP) ? p : o + TMP, n); }
  for (const [p, o, n] of extra) { mkdirSync(dirname(join(root, n)), { recursive: true }); renameSync(join(root, p.endsWith(TMP) ? p : o + TMP), join(root, n)); }
  removeEmptyDirs(root, renames.map(([p, o]) => (p.endsWith(TMP) ? p : o + TMP)));
  for (const e of edits) writeFileSync(join(root, e.to), e.out);
  const staged = [...new Set(edits.filter((e) => !e.untracked).map((e) => e.to))];
  for (let i = 0; i < staged.length; i += 200) git(root, 'add', '--', ...staged.slice(i, i + 200));
  if (commit) git(root, 'commit', '-q', '--no-verify', '-m', commitMsg(2));
  log(`done: ${renames.length} moved, ${edits.length} rewritten${commit ? ` (committed: ${git(root, 'log', '-2', '--format=%h %s').trim().replace(/\n/g, ' | ')})` : ' (staged; review with git diff --cached -M, then commit)'}`);
  return { renames, edits, extra };
}

/**
 * A branch that forked before the renumbering takes it as a MERGE of the renumbering commit: its tree renumbered by
 * this script, its parents its own tip and that commit. After it, `git merge master` has that commit as its base and
 * merges file by file under the new names (a plain merge would pair m16.solution.mjs with the old Stop Wildfire file).
 */
export function adoptBranch(root, { ref = 'master', untracked = true, log = console.log } = {}) {
  if (git(root, 'status', '--porcelain', '--untracked-files=no').trim()) throw new Error('commit or stash your changes first (git status is not clean)');
  const c1 = git(root, 'log', '--format=%H', '-1', '--fixed-strings', `--grep=${TRAILER}`, ref).trim();
  if (!c1) throw new Error(`no renumbering commit (trailer "${TRAILER}") on ${ref}`);
  const isAnc = (a, b) => { try { git(root, 'merge-base', '--is-ancestor', a, b); return true; } catch { return false; } };
  if (isAnc(c1, 'HEAD')) { log(`HEAD already has the renumbering ${c1.slice(0, 9)}: just git merge ${ref}`); return 'done'; }
  const before = git(root, 'rev-parse', `${c1}~2`).trim(); // the commit the renumbering was made on
  if (!isAnc(before, 'HEAD')) {
    log(`merging ${before.slice(0, 9)} (${ref} just before the renumbering) first`);
    try { git(root, 'merge', '--no-edit', before); } catch (err) {
      throw new Error(`the merge of ${before.slice(0, 9)} stopped (conflicts?): resolve, commit, then run --adopt again\n${err.stdout || ''}`);
    }
  }
  if (treeState(root) !== 'old') throw new Error(`the tree is not on the old ids (${treeState(root)})`);
  git(root, 'merge', '-q', '--no-commit', '-s', 'ours', c1);
  renumberTree(root, { untracked, log });
  const branch = git(root, 'rev-parse', '--abbrev-ref', 'HEAD').trim();
  git(root, 'commit', '-q', '--no-verify', '-m', `Renumber BEL mission ids on ${branch} (adopts the renumbering ${c1.slice(0, 9)})\n\ntools/dev/renumber-bel-missions.mjs --adopt: this branch's tree renumbered by the script, recorded as a merge of\n${c1.slice(0, 9)} so that merging ${ref} pairs every file with its new name.`);
  log(`adopted: ${git(root, 'log', '-1', '--format=%h %s').trim()}\nnow: git merge ${ref}`);
  return 'adopted';
}

// ------------------------------------------------------------------------------------------------ cli

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const args = process.argv.slice(2);
  const opt = (k) => { const a = args.find((x) => x === `--${k}` || x.startsWith(`--${k}=`)); return a == null ? null : a.includes('=') ? a.slice(a.indexOf('=') + 1) : true; };
  try {
    const root = opt('root') ? resolve(String(opt('root'))) : git(process.cwd(), 'rev-parse', '--show-toplevel').trim();
    if (opt('patch')) {
      const text = readFileSync(String(opt('patch')), 'utf8');
      const skipFile = (rel) => { try { return readFileSync(join(root, rel), 'utf8').includes('@renumber-skip'); } catch { return false; } };
      const out = mapPatch(text, { skipFile });
      if (opt('out')) writeFileSync(String(opt('out')), out); else process.stdout.write(out);
    } else if (args.includes('--text')) {
      for (const f of args.slice(args.indexOf('--text') + 1).filter((a) => !a.startsWith('--'))) {
        const rel = resolve(f).startsWith(root + '/') ? resolve(f).slice(root.length + 1) : f;
        const out = mapFileContent(rel, readFileSync(f));
        if (out != null) { writeFileSync(f, out); console.log(`rewrote ${f}`); }
      }
    } else if (opt('adopt')) {
      adoptBranch(root, { ref: typeof opt('ref') === 'string' ? opt('ref') : 'master', untracked: !opt('no-untracked') });
    } else {
      renumberTree(root, { dry: !!opt('dry-run'), diff: !!opt('diff'), untracked: !!opt('untracked'), force: !!opt('force'), commit: !!opt('commit') });
    }
  } catch (err) { console.error(`renumber-bel-missions: ${err.message}`); process.exit(1); }
}
