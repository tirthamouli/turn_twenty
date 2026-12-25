import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runM3OptimalWasmEval } from '../evals/m3-solvers.eval';
import { runM5BrowserE2eEval } from '../evals/m5-browser-e2e.eval';
import {
  EVAL_SUITES,
  aggregateScorecard,
  computeMilestone,
  renderEvalReportMarkdown,
  runRegisteredEvals,
  shouldFailExit,
  summarizeSuites,
} from '../evals/registry';
import type {
  EvalMetricValue,
  EvalScorecard,
  EvalSuiteDefinition,
  EvalSuiteId,
  EvalSuiteMilestone,
  EvalSuiteResult,
  EvalSuiteStatus,
} from '../evals/types';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const RUN_EVALS_SCRIPT = path.join(REPO_ROOT, 'scripts', 'run-evals.mjs');

interface ExpectedSuiteSpec {
  readonly id: EvalSuiteId;
  readonly milestone: EvalSuiteMilestone;
  readonly name: string;
  readonly thresholds: Readonly<Record<string, EvalMetricValue>>;
}

const CANONICAL_SUITE_SPECS: readonly ExpectedSuiteSpec[] = [
  {
    id: 'm1-core',
    milestone: 'M1',
    name: 'Core Mathematical & Group-Theory Invariants',
    thresholds: {
      random_walk_steps: 10000,
      parity_error_codes_verified: 8,
      facelet_cubie_roundtrips: 1000,
      projection_parity_cases: 100,
    },
  },
  {
    id: 'm2-playback-drift',
    milestone: 'M2',
    name: '3D Pivot Snap-to-Grid & Playback Zero-Drift Stress',
    thresholds: {
      consecutive_moves: 500,
      deterministic_scrubs: 100,
      max_position_drift: 0,
      max_quaternion_dot_error: 1e-12,
    },
  },
  {
    id: 'm3-fast-kociemba',
    milestone: 'M3',
    name: 'Custom Kociemba Two-Phase Fast Solver (100 Random States)',
    thresholds: {
      sample_size: 100,
      pass_rate: 1,
      max_htm_moves: 22,
      p50_solve_ms_max: 80,
      p95_solve_ms_max: 200,
    },
  },
  {
    id: 'm3-optimal-wasm',
    milestone: 'M3',
    name: 'Browser WASM Optimal Solver (cubeopt-wasm) Integrity & Cancel',
    thresholds: {
      sha256_assets_verified: true,
      hard_cancel_latency_ms_max: 100,
      coop_coep_fallback_verified: true,
      live_wasm_optimality: 'verified_in_m5_browser_then_passed',
      benchmark_scrambles_optimal_in_m5: true,
    },
  },
  {
    id: 'm5-browser-e2e',
    milestone: 'M5',
    name: 'Antigravity Browser E2E Visual, WebGL & A11y Scorecard',
    thresholds: {
      console_errors: 0,
      webgl_errors: 0,
      min_touch_target_px: 48,
      wcag_aa_contrast_pass: true,
      zero_native_scrollbars: true,
      non_overlapping_banners: true,
    },
  },
];

const FIXED_META = {
  generatedAt: '2026-12-24T12:00:00.000Z',
  gitSha: 'deadbeef1234567890abcdef1234567890abcdef',
  nodeVersion: 'v24.15.0',
} as const;

interface CliRunResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

const tempDirs: string[] = [];

function createTempOutDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'turn20-evals-'));
  tempDirs.push(dir);
  return dir;
}

function runEvalCliSubprocess(args: readonly string[]): CliRunResult {
  try {
    const stdout = execFileSync(process.execPath, [RUN_EVALS_SCRIPT, ...args], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { exitCode: 0, stdout, stderr: '' };
  } catch (err: unknown) {
    if (
      typeof err === 'object' &&
      err !== null &&
      'status' in err &&
      'stdout' in err &&
      'stderr' in err
    ) {
      const execErr = err as {
        status: number | null;
        stdout: string | Buffer;
        stderr: string | Buffer;
      };
      return {
        exitCode: execErr.status ?? 1,
        stdout: String(execErr.stdout),
        stderr: String(execErr.stderr),
      };
    }
    throw err;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function makeSuiteResult(
  id: EvalSuiteId,
  milestone: EvalSuiteMilestone,
  status: EvalSuiteStatus,
  overrides: Partial<EvalSuiteResult> = {},
): EvalSuiteResult {
  return {
    id,
    milestone,
    name: `Suite ${id}`,
    status,
    duration_ms: status === 'pending' ? 0 : 12.5,
    thresholds: { threshold_a: 1 },
    metrics: status === 'pending' ? {} : { metric_a: 1 },
    checks:
      status === 'pending'
        ? []
        : [
            {
              id: `${id}-check`,
              name: `${id} primary check`,
              status,
              detail: status === 'pass' ? 'within threshold' : 'threshold breached',
            },
          ],
    ...overrides,
  };
}

function makeCanonicalResults(
  statusById: Readonly<Record<EvalSuiteId, EvalSuiteStatus>>,
): EvalSuiteResult[] {
  return CANONICAL_SUITE_SPECS.map((spec) =>
    makeSuiteResult(spec.id, spec.milestone, statusById[spec.id], {
      name: spec.name,
      thresholds: spec.thresholds,
    }),
  );
}

function createClock(timestamps: readonly number[]): () => number {
  let index = 0;
  return () => {
    const value = timestamps[index];
    index += 1;
    if (value === undefined) {
      return timestamps.at(-1) ?? 0;
    }
    return value;
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('eval harness', () => {
  it('T1-schema-and-registry-thresholds: registers all 5 canonical suites with exact milestones and thresholds', async () => {
    expect(EVAL_SUITES).toHaveLength(5);

    const actualSpecs = EVAL_SUITES.map((suite) => ({
      id: suite.id,
      milestone: suite.milestone,
      name: suite.name,
      thresholds: suite.thresholds,
    }));
    expect(actualSpecs).toEqual(CANONICAL_SUITE_SPECS);

    const syntheticResults = makeCanonicalResults({
      'm1-core': 'pending',
      'm2-playback-drift': 'pending',
      'm3-fast-kociemba': 'pending',
      'm3-optimal-wasm': 'pending',
      'm5-browser-e2e': 'pending',
    });
    const scorecard = aggregateScorecard(syntheticResults, FIXED_META);

    expect(scorecard.schema_version).toBe(1);
    expect(scorecard.project).toBe('turn_twenty');
    expect(scorecard.generated_at).toBe(FIXED_META.generatedAt);
    expect(scorecard.git_sha).toBe(FIXED_META.gitSha);
    expect(scorecard.node_version).toBe(FIXED_META.nodeVersion);
    expect(scorecard.milestone).toBe('M0');
    expect(scorecard.summary).toEqual({
      total_suites: 5,
      passed: 0,
      failed: 0,
      pending: 5,
      overall_status: 'IN_PROGRESS',
    });
    expect(scorecard.suites.map((suite) => suite.id)).toEqual(
      CANONICAL_SUITE_SPECS.map((spec) => spec.id),
    );

    const liveScorecard = await runRegisteredEvals({
      generatedAt: FIXED_META.generatedAt,
      gitSha: FIXED_META.gitSha,
      nodeVersion: FIXED_META.nodeVersion,
    });
    expect(liveScorecard.schema_version).toBe(1);
    expect(liveScorecard.project).toBe('turn_twenty');
    expect(liveScorecard.generated_at).toBe(FIXED_META.generatedAt);
    expect(liveScorecard.git_sha).toBe(FIXED_META.gitSha);
    expect(liveScorecard.node_version).toBe(FIXED_META.nodeVersion);
    expect(liveScorecard.summary.total_suites).toBe(5);
    expect(liveScorecard.summary.failed).toBe(0);
    expect(['IN_PROGRESS', 'PASS']).toContain(liveScorecard.summary.overall_status);
    expect(liveScorecard.suites.map((suite) => suite.id)).toEqual(
      CANONICAL_SUITE_SPECS.map((spec) => spec.id),
    );
    expect(shouldFailExit(liveScorecard)).toBe(false);
  }, 30_000);

  it('T2-progressive-status-and-milestone-aggregation: computes status, milestone, summary, and exit behavior across all states', () => {
    const allPending = makeCanonicalResults({
      'm1-core': 'pending',
      'm2-playback-drift': 'pending',
      'm3-fast-kociemba': 'pending',
      'm3-optimal-wasm': 'pending',
      'm5-browser-e2e': 'pending',
    });
    const pendingCard = aggregateScorecard(allPending, FIXED_META);
    expect(computeMilestone(allPending)).toBe('M0');
    expect(summarizeSuites(allPending)).toEqual({
      total_suites: 5,
      passed: 0,
      failed: 0,
      pending: 5,
      overall_status: 'IN_PROGRESS',
    });
    expect(pendingCard.milestone).toBe('M0');
    expect(pendingCard.summary.overall_status).toBe('IN_PROGRESS');
    expect(shouldFailExit(pendingCard)).toBe(false);

    const m1Pass = makeCanonicalResults({
      'm1-core': 'pass',
      'm2-playback-drift': 'pending',
      'm3-fast-kociemba': 'pending',
      'm3-optimal-wasm': 'pending',
      'm5-browser-e2e': 'pending',
    });
    const m1Card = aggregateScorecard(m1Pass, FIXED_META);
    expect(m1Card.milestone).toBe('M1');
    expect(m1Card.summary).toEqual({
      total_suites: 5,
      passed: 1,
      failed: 0,
      pending: 4,
      overall_status: 'IN_PROGRESS',
    });
    expect(shouldFailExit(m1Card)).toBe(false);

    const m3Pass = makeCanonicalResults({
      'm1-core': 'pass',
      'm2-playback-drift': 'pass',
      'm3-fast-kociemba': 'pass',
      'm3-optimal-wasm': 'pass',
      'm5-browser-e2e': 'pending',
    });
    const m3Card = aggregateScorecard(m3Pass, FIXED_META);
    expect(m3Card.milestone).toBe('M3');
    expect(m3Card.summary).toEqual({
      total_suites: 5,
      passed: 4,
      failed: 0,
      pending: 1,
      overall_status: 'IN_PROGRESS',
    });
    expect(shouldFailExit(m3Card)).toBe(false);

    const allPass = makeCanonicalResults({
      'm1-core': 'pass',
      'm2-playback-drift': 'pass',
      'm3-fast-kociemba': 'pass',
      'm3-optimal-wasm': 'pass',
      'm5-browser-e2e': 'pass',
    });
    const passCard = aggregateScorecard(allPass, FIXED_META);
    expect(passCard.milestone).toBe('M5');
    expect(passCard.summary).toEqual({
      total_suites: 5,
      passed: 5,
      failed: 0,
      pending: 0,
      overall_status: 'PASS',
    });
    expect(shouldFailExit(passCard)).toBe(false);

    const failWithPending = makeCanonicalResults({
      'm1-core': 'pass',
      'm2-playback-drift': 'fail',
      'm3-fast-kociemba': 'pending',
      'm3-optimal-wasm': 'pending',
      'm5-browser-e2e': 'pending',
    });
    const failPendingCard = aggregateScorecard(failWithPending, FIXED_META);
    expect(failPendingCard.milestone).toBe('M1');
    expect(failPendingCard.summary).toEqual({
      total_suites: 5,
      passed: 1,
      failed: 1,
      pending: 3,
      overall_status: 'FAIL',
    });
    expect(shouldFailExit(failPendingCard)).toBe(true);

    const failWithPasses = makeCanonicalResults({
      'm1-core': 'pass',
      'm2-playback-drift': 'pass',
      'm3-fast-kociemba': 'pass',
      'm3-optimal-wasm': 'pass',
      'm5-browser-e2e': 'fail',
    });
    const failPassCard = aggregateScorecard(failWithPasses, FIXED_META);
    expect(failPassCard.milestone).toBe('M3');
    expect(failPassCard.summary).toEqual({
      total_suites: 5,
      passed: 4,
      failed: 1,
      pending: 0,
      overall_status: 'FAIL',
    });
    expect(shouldFailExit(failPassCard)).toBe(true);

    const emptyList: EvalSuiteResult[] = [];
    const emptyCard = aggregateScorecard(emptyList, FIXED_META);
    expect(computeMilestone(emptyList)).toBe('M0');
    expect(summarizeSuites(emptyList)).toEqual({
      total_suites: 0,
      passed: 0,
      failed: 0,
      pending: 0,
      overall_status: 'IN_PROGRESS',
    });
    expect(emptyCard.milestone).toBe('M0');
    expect(emptyCard.summary.overall_status).toBe('IN_PROGRESS');
    expect(shouldFailExit(emptyCard)).toBe(false);

    const mutableSuites = [...m1Pass];
    const clonedCard = aggregateScorecard(mutableSuites, FIXED_META);
    mutableSuites.pop();
    expect(clonedCard.suites).toHaveLength(5);
  });

  it('T3-runner-execution-error-catching-and-timing: handles omitted run, pending return, sync/async suites, artifacts, and caught exceptions', async () => {
    const executionOrder: string[] = [];
    const sourceThresholds: Record<string, EvalMetricValue> = { limit: 10 };

    const suites: EvalSuiteDefinition[] = [
      {
        id: 'm1-core',
        milestone: 'M1',
        name: 'Omitted Run Suite',
        thresholds: sourceThresholds,
      },
      {
        id: 'm2-playback-drift',
        milestone: 'M2',
        name: 'Explicit Pending Suite',
        thresholds: { max_drift: 0 },
        run: () => {
          executionOrder.push('m2-playback-drift');
          return {
            status: 'pending',
            metrics: {},
            checks: [],
            artifacts: [],
          };
        },
      },
      {
        id: 'm3-fast-kociemba',
        milestone: 'M3',
        name: 'Sync Active Suite',
        thresholds: { p95_solve_ms_max: 200 },
        run: () => {
          executionOrder.push('m3-fast-kociemba');
          return {
            status: 'pass',
            metrics: { p95_solve_ms: 42.3, pass_rate: 1 },
            checks: [
              {
                id: 'solve-rate',
                name: '100% solved',
                status: 'pass',
                detail: '100/100 verified',
              },
            ],
            artifacts: ['docs/eval-results/kociemba.json'],
          };
        },
      },
      {
        id: 'm3-optimal-wasm',
        milestone: 'M3',
        name: 'Async Active Suite (Negative Clock Delta Clamped)',
        thresholds: { sha256_assets_verified: true },
        run: () => {
          executionOrder.push('m3-optimal-wasm');
          return Promise.resolve({
            status: 'pass' as const,
            metrics: { sha256_assets_verified: true },
            checks: [
              {
                id: 'sha256',
                name: 'WASM SHA256 verified',
                status: 'pass' as const,
              },
            ],
          });
        },
      },
      {
        id: 'm5-browser-e2e',
        milestone: 'M5',
        name: 'Sync Throw Suite',
        thresholds: { console_errors: 0 },
        run: () => {
          executionOrder.push('m5-browser-e2e');
          throw new Error('sync boom');
        },
      },
    ];

    // Clock pairs for suites with a run function:
    // m2-playback-drift: 100 -> 150 (explicit pending must still record 0)
    // m3-fast-kociemba: 200 -> 212.346 (rounds to 12.35)
    // m3-optimal-wasm: 300 -> 295 (clamped to 0)
    // m5-browser-e2e: 400 -> 405.1 (5.1)
    const nowMs = createClock([100, 150, 200, 212.346, 300, 295, 400, 405.1]);

    const scorecard = await runRegisteredEvals({
      suites,
      generatedAt: FIXED_META.generatedAt,
      gitSha: FIXED_META.gitSha,
      nodeVersion: FIXED_META.nodeVersion,
      nowMs,
    });

    sourceThresholds.limit = 999;

    expect(executionOrder).toEqual([
      'm2-playback-drift',
      'm3-fast-kociemba',
      'm3-optimal-wasm',
      'm5-browser-e2e',
    ]);
    expect(scorecard.summary).toEqual({
      total_suites: 5,
      passed: 2,
      failed: 1,
      pending: 2,
      overall_status: 'FAIL',
    });
    expect(scorecard.milestone).toBe('M3');
    expect(shouldFailExit(scorecard)).toBe(true);

    const [omitted, explicitPending, syncPass, asyncPass, syncThrow] = scorecard.suites;
    expect(omitted).toEqual({
      id: 'm1-core',
      milestone: 'M1',
      name: 'Omitted Run Suite',
      status: 'pending',
      duration_ms: 0,
      thresholds: { limit: 10 },
      metrics: {},
      checks: [],
    });

    expect(explicitPending?.status).toBe('pending');
    expect(explicitPending?.duration_ms).toBe(0);
    expect(explicitPending?.artifacts).toBeUndefined();

    expect(syncPass?.status).toBe('pass');
    expect(syncPass?.duration_ms).toBe(12.35);
    expect(syncPass?.metrics).toEqual({ p95_solve_ms: 42.3, pass_rate: 1 });
    expect(syncPass?.artifacts).toEqual(['docs/eval-results/kociemba.json']);

    expect(asyncPass?.status).toBe('pass');
    expect(asyncPass?.duration_ms).toBe(0);
    expect(asyncPass?.artifacts).toBeUndefined();

    expect(syncThrow?.status).toBe('fail');
    expect(syncThrow?.duration_ms).toBe(5.1);
    expect(syncThrow?.metrics).toEqual({});
    expect(syncThrow?.checks).toHaveLength(1);
    const syncErrCheck = syncThrow?.checks[0];
    expect(syncErrCheck?.id).toBe('unhandled-error');
    expect(syncErrCheck?.status).toBe('fail');
    expect(syncErrCheck?.detail).toContain('sync boom');

    const asyncRejectCard = await runRegisteredEvals({
      suites: [
        {
          id: 'm3-optimal-wasm',
          milestone: 'M3',
          name: 'Async Reject Suite',
          thresholds: {},
          run: () => Promise.reject(new Error('async boom')),
        },
      ],
      generatedAt: FIXED_META.generatedAt,
      gitSha: FIXED_META.gitSha,
      nodeVersion: FIXED_META.nodeVersion,
      nowMs: createClock([10, 12.25]),
    });

    expect(asyncRejectCard.summary.overall_status).toBe('FAIL');
    expect(shouldFailExit(asyncRejectCard)).toBe(true);
    const asyncFail = asyncRejectCard.suites[0];
    expect(asyncFail?.status).toBe('fail');
    expect(asyncFail?.duration_ms).toBe(2.25);
    expect(asyncFail?.checks[0]?.id).toBe('unhandled-error');
    expect(asyncFail?.checks[0]?.status).toBe('fail');
    expect(asyncFail?.checks[0]?.detail).toContain('async boom');
  });

  it('T4-deterministic-markdown-rendering: emits deterministic Markdown with metadata, escaped 5-column table, and Check Ledger', () => {
    const buildCard = (reverseKeys: boolean): EvalScorecard => {
      const m1Thresholds: Record<string, EvalMetricValue> = reverseKeys
        ? { z_key: 2, a_key: 1 }
        : { a_key: 1, z_key: 2 };
      const m1Metrics: Record<string, EvalMetricValue> = reverseKeys
        ? { summary: 'ok | fast', alpha: 100 }
        : { alpha: 100, summary: 'ok | fast' };

      const suites: EvalSuiteResult[] = [
        makeSuiteResult('m1-core', 'M1', 'pass', {
          name: 'Core Mathematical & Group-Theory Invariants',
          duration_ms: 15.25,
          thresholds: m1Thresholds,
          metrics: m1Metrics,
          checks: [
            {
              id: 'walk-check',
              name: 'Random walk | bijection',
              status: 'pass',
              detail: '10000 steps | 0 drift',
            },
          ],
          artifacts: ['docs/eval-results/m1-core.json'],
        }),
        makeSuiteResult('m2-playback-drift', 'M2', 'fail', {
          name: '3D Pivot Snap-to-Grid & Playback Zero-Drift Stress',
          duration_ms: 8.5,
          thresholds: { max_position_drift: 0 },
          metrics: { max_position_drift: 0.01 },
          checks: [
            {
              id: 'drift-check',
              name: 'Position drift',
              status: 'fail',
              detail: 'expected 0 got 0.01',
            },
          ],
        }),
        makeSuiteResult('m3-fast-kociemba', 'M3', 'pending', {
          name: 'Custom Kociemba Two-Phase Fast Solver (100 Random States)',
          thresholds: { sample_size: 100 },
        }),
        makeSuiteResult('m3-optimal-wasm', 'M3', 'pending', {
          name: 'Browser WASM Optimal Solver (cubeopt-wasm) Integrity & Cancel',
          thresholds: { sha256_assets_verified: true },
        }),
        makeSuiteResult('m5-browser-e2e', 'M5', 'pending', {
          name: 'Antigravity Browser E2E Visual, WebGL & A11y Scorecard',
          thresholds: { console_errors: 0 },
        }),
      ];
      return aggregateScorecard(suites, FIXED_META);
    };

    const mdA = renderEvalReportMarkdown(buildCard(false));
    const mdA2 = renderEvalReportMarkdown(buildCard(false));
    const mdB = renderEvalReportMarkdown(buildCard(true));

    expect(mdA).toBe(mdA2);
    expect(mdA).toBe(mdB);

    expect(mdA.endsWith('\n')).toBe(true);
    expect(mdA.endsWith('\n\n')).toBe(false);

    expect(mdA).toContain('# Turn20 — Automated Evaluation Scorecard');
    expect(mdA).toContain(FIXED_META.gitSha);
    expect(mdA).toContain('M1');
    expect(mdA).toContain('FAIL');
    expect(mdA).toContain(FIXED_META.generatedAt);
    expect(mdA).toContain(FIXED_META.nodeVersion);

    expect(mdA).toContain('Suite ID');
    expect(mdA).toContain('Milestone');
    expect(mdA).toContain('Status');
    expect(mdA).toContain('Duration');
    expect(mdA).toContain('Key Recorded Metrics');

    for (const spec of CANONICAL_SUITE_SPECS) {
      expect(mdA).toContain(spec.id);
    }

    const m1TableLine = mdA
      .split('\n')
      .find((line) => line.startsWith('| m1-core ') || line.startsWith('| `m1-core` '));
    expect(m1TableLine).toBeDefined();
    if (m1TableLine !== undefined) {
      expect(m1TableLine).toContain('PASS');
      expect(m1TableLine).toContain('15.25');
      expect(m1TableLine).toContain(String.raw`ok \| fast`);
      const unescapedColumns = m1TableLine.split(/(?<!\\)\|/).slice(1, -1);
      expect(unescapedColumns).toHaveLength(5);
    }

    const m1MetricOrder = mdA.indexOf('alpha=100');
    const m1SecondMetric = mdA.indexOf(String.raw`summary=ok \| fast`);
    expect(m1MetricOrder).toBeGreaterThan(-1);
    expect(m1SecondMetric).toBeGreaterThan(m1MetricOrder);

    expect(mdA).toContain('## Suite Details & Check Ledger');
    expect(mdA).toContain('walk-check');
    expect(mdA).toContain('10000 steps | 0 drift');
    expect(mdA).toContain('drift-check');
    expect(mdA).toContain('expected 0 got 0.01');
    expect(mdA).toContain('docs/eval-results/m1-core.json');
  });

  it('T5-e2e-cli-runner-temp-outdir: writes valid latest.json and EVAL_REPORT.md to --out-dir and rejects unknown flags with exit code 2', () => {
    const outDir = createTempOutDir();
    const okResult = runEvalCliSubprocess(['--out-dir', outDir]);

    expect(okResult.exitCode).toBe(0);

    const jsonPath = path.join(outDir, 'latest.json');
    const mdPath = path.join(outDir, 'EVAL_REPORT.md');
    expect(fs.existsSync(jsonPath)).toBe(true);
    expect(fs.existsSync(mdPath)).toBe(true);

    const parsed: unknown = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    expect(isRecord(parsed)).toBe(true);
    if (!isRecord(parsed)) return;

    expect(parsed.schema_version).toBe(1);
    expect(parsed.project).toBe('turn_twenty');
    const gitSha = parsed.git_sha;
    expect(typeof gitSha).toBe('string');
    if (typeof gitSha !== 'string') return;
    expect(gitSha.length).toBeGreaterThan(0);

    const generatedAt = parsed.generated_at;
    expect(typeof generatedAt).toBe('string');
    if (typeof generatedAt !== 'string') return;
    expect(Number.isNaN(Date.parse(generatedAt))).toBe(false);

    expect(typeof parsed.node_version).toBe('string');
    expect(['M0', 'M1', 'M2', 'M3', 'M4', 'M5']).toContain(parsed.milestone);

    expect(isRecord(parsed.summary)).toBe(true);
    if (isRecord(parsed.summary)) {
      expect(parsed.summary.total_suites).toBe(5);
      expect(parsed.summary.failed).toBe(0);
      expect(['IN_PROGRESS', 'PASS']).toContain(parsed.summary.overall_status);
      const passed = typeof parsed.summary.passed === 'number' ? parsed.summary.passed : -1;
      const failed = typeof parsed.summary.failed === 'number' ? parsed.summary.failed : -1;
      const pending = typeof parsed.summary.pending === 'number' ? parsed.summary.pending : -1;
      expect(passed + failed + pending).toBe(5);
    }

    expect(Array.isArray(parsed.suites)).toBe(true);
    if (Array.isArray(parsed.suites)) {
      const ids = parsed.suites.map((suite: unknown) =>
        isRecord(suite) ? suite.id : undefined,
      );
      expect(ids).toEqual(CANONICAL_SUITE_SPECS.map((spec) => spec.id));
    }

    const report = fs.readFileSync(mdPath, 'utf8');
    expect(report).toContain('# Turn20 — Automated Evaluation Scorecard');
    expect(report).toContain(gitSha);
    expect(report).toContain('Suite ID');
    expect(report).toContain('## Suite Details & Check Ledger');
    for (const spec of CANONICAL_SUITE_SPECS) {
      expect(report).toContain(spec.id);
    }
    expect(report.endsWith('\n')).toBe(true);

    const badFlagResult = runEvalCliSubprocess(['--unknown-flag']);
    expect(badFlagResult.exitCode).toBe(2);
    expect(badFlagResult.stderr.length).toBeGreaterThan(0);
  }, 30_000);

  it('T6-dual-tier-wasm-and-subpath-preview-gates: enforces cube48opt3 checksum pin, dual-tier bridge/evidence, and subpath preview checks', async () => {
    // Positive check against the real repo and evals/m5-e2e-results.json
    const m3Pass = await runM3OptimalWasmEval({ repoRoot: REPO_ROOT });
    expect(m3Pass.status).toBe('pass');
    expect(m3Pass.metrics['wasm_binary_checksum_pins_verified']).toBe(true);
    expect(m3Pass.metrics['zero_cheat_bridge_verified']).toBe(true);
    expect(m3Pass.metrics['output_parser_cases_verified']).toBe(14);
    expect(m3Pass.metrics['live_wasm_optimality']).toBe('passed');
    expect(m3Pass.checks.find((c) => c.id === 'wasm-binary-checksum-pins')?.status).toBe('pass');
    expect(m3Pass.checks.find((c) => c.id === 'live-wasm-optimality')?.status).toBe('pass');

    const m5Pass = runM5BrowserE2eEval({ repoRoot: REPO_ROOT });
    expect(m5Pass.status).toBe('pass');
    expect(m5Pass.metrics['optimal_tiers_verified']).toBe(2);
    expect(m5Pass.metrics['production_subpath_preview_verified']).toBe(true);
    expect(m5Pass.checks.find((c) => c.id === 'e2e-production-subpath-preview')?.status).toBe('pass');

    // Negative check: reject cube48opt1-only evidence in BOTH M3 and M5
    const tempDir = createTempOutDir();
    const baseEvidence = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'evals', 'm5-e2e-results.json'), 'utf8'),
    ) as Record<string, unknown>;
    const baseOptimal = (baseEvidence['optimal_wasm'] ?? {}) as Record<string, unknown>;
    const baseTierResults = (baseOptimal['tier_results'] ?? {}) as Record<string, unknown>;

    const opt1OnlyPath = path.join(tempDir, 'opt1-only.json');
    fs.writeFileSync(
      opt1OnlyPath,
      JSON.stringify({
        ...baseEvidence,
        optimal_wasm: {
          ...baseOptimal,
          tier: 'cube48opt1',
          tiers_verified: ['cube48opt1'],
          tier_results: { cube48opt1: baseTierResults['cube48opt1'] },
        },
      }),
    );

    const m3Opt1Only = await runM3OptimalWasmEval({
      repoRoot: REPO_ROOT,
      m5ResultsPath: opt1OnlyPath,
    });
    expect(m3Opt1Only.status).toBe('fail');
    expect(m3Opt1Only.checks.find((c) => c.id === 'live-wasm-optimality')?.status).toBe('fail');

    const m5Opt1Only = runM5BrowserE2eEval({ repoRoot: REPO_ROOT, resultsPath: opt1OnlyPath });
    expect(m5Opt1Only.status).toBe('fail');
    expect(m5Opt1Only.checks.find((c) => c.id === 'e2e-optimal-wasm-benchmarks')?.status).toBe('fail');

    // Negative check: reject cube48opt3 missing init_progress_observed
    const noProgressPath = path.join(tempDir, 'no-progress.json');
    const opt3Entry = (baseTierResults['cube48opt3'] ?? {}) as Record<string, unknown>;
    fs.writeFileSync(
      noProgressPath,
      JSON.stringify({
        ...baseEvidence,
        optimal_wasm: {
          ...baseOptimal,
          tier_results: {
            ...baseTierResults,
            cube48opt3: { ...opt3Entry, init_progress_observed: false },
          },
        },
      }),
    );
    const m3NoProg = await runM3OptimalWasmEval({
      repoRoot: REPO_ROOT,
      m5ResultsPath: noProgressPath,
    });
    expect(m3NoProg.status).toBe('fail');
    const m5NoProg = runM5BrowserE2eEval({ repoRoot: REPO_ROOT, resultsPath: noProgressPath });
    expect(m5NoProg.status).toBe('fail');

    // Negative check: reject invalid production_subpath_preview
    const badSubpathPath = path.join(tempDir, 'bad-subpath.json');
    fs.writeFileSync(
      badSubpathPath,
      JSON.stringify({
        ...baseEvidence,
        production_subpath_preview: {
          base_path: '/',
          preview_origin: '',
          cross_origin_isolated: false,
          wasm_assets_loaded_under_subpath: false,
          coi_serviceworker_registered_or_headers_active: false,
          console_errors: 1,
        },
      }),
    );
    const m5BadSubpath = runM5BrowserE2eEval({
      repoRoot: REPO_ROOT,
      resultsPath: badSubpathPath,
    });
    expect(m5BadSubpath.status).toBe('fail');
    expect(m5BadSubpath.metrics['production_subpath_preview_verified']).toBe(false);
    expect(m5BadSubpath.checks.find((c) => c.id === 'e2e-production-subpath-preview')?.status).toBe(
      'fail',
    );
  }, 30_000);

  it('T7-m5-ux-perf-focus-and-6-screenshots: validates M3E progress, live telemetry, Validator QA, Focus Mode, unclipped cube & all 6 proof screenshots', () => {
    const m5Pass = runM5BrowserE2eEval({ repoRoot: REPO_ROOT });
    expect(m5Pass.status).toBe('pass');
    expect(m5Pass.metrics['screenshots_verified']).toBe(6);
    expect(m5Pass.metrics['mobile_focus_mode_verified']).toBe(true);
    expect(m5Pass.metrics['mobile_unobstructed_focus_pct']).toBeGreaterThanOrEqual(83);
    expect(m5Pass.metrics['mobile_portrait_cube_unclipped']).toBe(true);
    expect(m5Pass.metrics['m3_expressive_wavy_progress_verified']).toBe(true);
    expect(m5Pass.metrics['live_telemetry_ticker_verified']).toBe(true);
    expect(m5Pass.metrics['dev_validator_qa_nondestructive_verified']).toBe(true);
    expect(m5Pass.checks.find((c) => c.id === 'e2e-proof-screenshots')?.name).toContain(
      'All 6 proof screenshots',
    );

    const tempDir = createTempOutDir();
    const baseEvidence = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'evals', 'm5-e2e-results.json'), 'utf8'),
    ) as Record<string, unknown>;
    const baseUx = (baseEvidence['ux_and_a11y'] ?? {}) as Record<string, unknown>;
    const baseScreenshots = (baseEvidence['screenshots'] ?? []) as string[];

    // Negative: missing 5th screenshot
    const missing5thPath = path.join(tempDir, 'missing-5th.json');
    fs.writeFileSync(
      missing5thPath,
      JSON.stringify({
        ...baseEvidence,
        screenshots: baseScreenshots.filter(
          (item) => item !== 'docs/eval-results/screenshots/desktop-m3-wavy-telemetry.png',
        ),
      }),
    );
    const missing5thResult = runM5BrowserE2eEval({ repoRoot: REPO_ROOT, resultsPath: missing5thPath });
    expect(missing5thResult.status).toBe('fail');
    expect(missing5thResult.checks.find((c) => c.id === 'e2e-proof-screenshots')?.status).toBe('fail');

    // Negative: missing 6th screenshot
    const missing6thPath = path.join(tempDir, 'missing-6th.json');
    fs.writeFileSync(
      missing6thPath,
      JSON.stringify({
        ...baseEvidence,
        screenshots: baseScreenshots.filter(
          (item) => item !== 'docs/eval-results/screenshots/mobile-focus-playing.png',
        ),
      }),
    );
    const missing6thResult = runM5BrowserE2eEval({ repoRoot: REPO_ROOT, resultsPath: missing6thPath });
    expect(missing6thResult.status).toBe('fail');
    expect(missing6thResult.checks.find((c) => c.id === 'e2e-proof-screenshots')?.status).toBe('fail');

    // Negative: mobile_unobstructed_focus_pct < 83
    const lowFocusPctPath = path.join(tempDir, 'low-focus-pct.json');
    fs.writeFileSync(
      lowFocusPctPath,
      JSON.stringify({
        ...baseEvidence,
        ux_and_a11y: { ...baseUx, mobile_unobstructed_focus_pct: 82.9 },
      }),
    );
    const lowFocusPctResult = runM5BrowserE2eEval({
      repoRoot: REPO_ROOT,
      resultsPath: lowFocusPctPath,
    });
    expect(lowFocusPctResult.status).toBe('fail');
    expect(lowFocusPctResult.checks.find((c) => c.id === 'e2e-ux-and-a11y')?.status).toBe('fail');

    // Negative: missing mobile_unobstructed_focus_pct
    const noFocusPctUx = { ...baseUx };
    delete noFocusPctUx['mobile_unobstructed_focus_pct'];
    const noFocusPctPath = path.join(tempDir, 'no-focus-pct.json');
    fs.writeFileSync(
      noFocusPctPath,
      JSON.stringify({
        ...baseEvidence,
        ux_and_a11y: noFocusPctUx,
      }),
    );
    const noFocusPctResult = runM5BrowserE2eEval({
      repoRoot: REPO_ROOT,
      resultsPath: noFocusPctPath,
    });
    expect(noFocusPctResult.status).toBe('fail');
    expect(noFocusPctResult.checks.find((c) => c.id === 'e2e-ux-and-a11y')?.status).toBe('fail');

    // Negative: each new UX boolean set to false
    const newUxFlags = [
      'mobile_focus_mode_verified',
      'mobile_portrait_cube_unclipped',
      'm3_expressive_wavy_progress_verified',
      'live_telemetry_ticker_verified',
      'dev_validator_qa_nondestructive_verified',
    ] as const;

    for (const flag of newUxFlags) {
      const flagPath = path.join(tempDir, `false-${flag}.json`);
      fs.writeFileSync(
        flagPath,
        JSON.stringify({
          ...baseEvidence,
          ux_and_a11y: { ...baseUx, [flag]: false },
        }),
      );
      const flagResult = runM5BrowserE2eEval({ repoRoot: REPO_ROOT, resultsPath: flagPath });
      expect(flagResult.status).toBe('fail');
      expect(flagResult.metrics[flag]).toBe(false);
      expect(flagResult.checks.find((c) => c.id === 'e2e-ux-and-a11y')?.status).toBe('fail');
    }
  });
});
