#!/usr/bin/env node
/**
 * Progressive Vite SSR evaluation harness runner for Turn20.
 * Loads /evals/registry.ts via Vite's built-in SSR module runner, writes
 * deterministic JSON & Markdown scorecards, and sets exit code based on failures.
 *
 * Usage: node scripts/run-evals.mjs [--root <dir>] [--out-dir <dir>]
 * Exit codes: 0 = PASS or IN_PROGRESS (zero failures), 1 = FAIL or runtime error, 2 = usage error.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const DEFAULT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

class CliUsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CliUsageError';
  }
}

function parseCliArgs(argv) {
  let rootDir = null;
  let outDir = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) {
        throw new CliUsageError('Missing value for --root');
      }
      rootDir = next;
    } else if (arg === '--out-dir') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) {
        throw new CliUsageError('Missing value for --out-dir');
      }
      outDir = next;
    } else {
      throw new CliUsageError(`Unknown argument: ${arg}`);
    }
  }

  return { rootDir, outDir };
}

function resolveGitSha(rootDir) {
  try {
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return sha.length > 0 ? sha : 'working-tree';
  } catch {
    return 'working-tree';
  }
}

export async function runEvalCli(argv = process.argv.slice(2)) {
  const parsed = parseCliArgs(argv);
  const rootDir = path.resolve(parsed.rootDir ?? DEFAULT_ROOT);
  const envOutDir = process.env.TURN20_EVAL_OUT_DIR;
  const outDir = path.resolve(
    parsed.outDir ?? (envOutDir && envOutDir.length > 0 ? envOutDir : path.join(rootDir, 'docs', 'eval-results')),
  );

  const server = await createServer({
    root: rootDir,
    server: { middlewareMode: true, watch: null },
    appType: 'custom',
    logLevel: 'silent',
    optimizeDeps: { noDiscovery: true },
  });

  let scorecard;
  let markdown;
  let exitCode;
  try {
    const registry = await server.ssrLoadModule('/evals/registry.ts');
    const gitSha = resolveGitSha(rootDir);
    scorecard = await registry.runRegisteredEvals({ gitSha });
    markdown = registry.renderEvalReportMarkdown(scorecard);
    exitCode = registry.shouldFailExit(scorecard) ? 1 : 0;
  } finally {
    await server.close();
  }

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'latest.json'), `${JSON.stringify(scorecard, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(outDir, 'EVAL_REPORT.md'), markdown, 'utf8');

  const { summary, milestone } = scorecard;
  console.log(
    `[eval] ${summary.overall_status} (${milestone}): ${summary.passed} passed, ${summary.failed} failed, ${summary.pending} pending -> ${outDir}`,
  );

  return { scorecard, markdown, outDir, exitCode };
}

function isCliEntry() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
  }
}

if (isCliEntry()) {
  try {
    const result = await runEvalCli(process.argv.slice(2));
    process.exitCode = result.exitCode;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[eval] ERROR: ${message}`);
    process.exitCode = err instanceof CliUsageError ? 2 : 1;
  }
}
