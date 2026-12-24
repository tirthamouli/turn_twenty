import { runM1CoreEval } from './m1-core.eval';
import { runM2PlaybackDriftEval } from './m2-playback-drift.eval';
import { runM3FastKociembaEval, runM3OptimalWasmEval } from './m3-solvers.eval';
import { runM5BrowserE2eEval } from './m5-browser-e2e.eval';
import type {
  EvalMetricValue,
  EvalMilestone,
  EvalOverallStatus,
  EvalScorecard,
  EvalScorecardSummary,
  EvalSuiteDefinition,
  EvalSuiteResult,
  EvalSuiteStatus,
  RunEvalsOptions,
  ScorecardMetadata,
} from './types';

const MILESTONE_RANK: Readonly<Record<EvalMilestone, number>> = {
  M0: 0,
  M1: 1,
  M2: 2,
  M3: 3,
  M4: 4,
  M5: 5,
};

export const EVAL_SUITES: readonly EvalSuiteDefinition[] = [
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
    run: runM1CoreEval,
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
    run: runM2PlaybackDriftEval,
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
    run: runM3FastKociembaEval,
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
    run: () => runM3OptimalWasmEval(),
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
    run: () => runM5BrowserE2eEval(),
  },
];

export function computeMilestone(suites: readonly EvalSuiteResult[]): EvalMilestone {
  let highest: EvalMilestone = 'M0';
  for (const suite of suites) {
    if (suite.status === 'pass' && MILESTONE_RANK[suite.milestone] > MILESTONE_RANK[highest]) {
      highest = suite.milestone;
    }
  }
  return highest;
}

export function summarizeSuites(suites: readonly EvalSuiteResult[]): EvalScorecardSummary {
  let passed = 0;
  let failed = 0;
  let pending = 0;

  for (const suite of suites) {
    switch (suite.status) {
      case 'pass':
        passed += 1;
        break;
      case 'fail':
        failed += 1;
        break;
      case 'pending':
        pending += 1;
        break;
    }
  }

  const totalSuites = suites.length;
  let overallStatus: EvalOverallStatus;
  if (failed > 0) {
    overallStatus = 'FAIL';
  } else if (totalSuites > 0 && passed === totalSuites) {
    overallStatus = 'PASS';
  } else {
    overallStatus = 'IN_PROGRESS';
  }

  return {
    total_suites: totalSuites,
    passed,
    failed,
    pending,
    overall_status: overallStatus,
  };
}

export function aggregateScorecard(
  suites: readonly EvalSuiteResult[],
  meta: ScorecardMetadata,
): EvalScorecard {
  return {
    schema_version: 1,
    project: 'turn_twenty',
    generated_at: meta.generatedAt,
    git_sha: meta.gitSha,
    node_version: meta.nodeVersion,
    milestone: computeMilestone(suites),
    summary: summarizeSuites(suites),
    suites: [...suites],
  };
}

export function shouldFailExit(scorecard: EvalScorecard): boolean {
  return scorecard.summary.overall_status === 'FAIL';
}

function roundDurationMs(elapsedMs: number): number {
  return Math.max(0, Math.round(elapsedMs * 100) / 100);
}

function cloneMetrics(
  record: Readonly<Record<string, EvalMetricValue>>,
): Record<string, EvalMetricValue> {
  return { ...record };
}

export async function runRegisteredEvals(options: RunEvalsOptions = {}): Promise<EvalScorecard> {
  const suites = options.suites ?? EVAL_SUITES;
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const gitSha = options.gitSha ?? 'working-tree';
  const nodeVersion = options.nodeVersion ?? process.version;
  const nowMs = options.nowMs ?? (() => performance.now());

  const results: EvalSuiteResult[] = [];

  for (const suite of suites) {
    if (suite.run === undefined) {
      results.push({
        id: suite.id,
        milestone: suite.milestone,
        name: suite.name,
        status: 'pending',
        duration_ms: 0,
        thresholds: cloneMetrics(suite.thresholds),
        metrics: {},
        checks: [],
      });
      continue;
    }

    const startMs = nowMs();
    try {
      const output = await suite.run();
      const elapsedMs = roundDurationMs(nowMs() - startMs);
      const durationMs = output.status === 'pending' ? 0 : elapsedMs;
      const baseResult: EvalSuiteResult = {
        id: suite.id,
        milestone: suite.milestone,
        name: suite.name,
        status: output.status,
        duration_ms: durationMs,
        thresholds: cloneMetrics(suite.thresholds),
        metrics: cloneMetrics(output.metrics),
        checks: output.checks.map((check) => ({ ...check })),
      };
      if (output.artifacts !== undefined && output.artifacts.length > 0) {
        results.push({ ...baseResult, artifacts: [...output.artifacts] });
      } else {
        results.push(baseResult);
      }
    } catch (err: unknown) {
      const durationMs = roundDurationMs(nowMs() - startMs);
      const detail = err instanceof Error ? err.message : String(err);
      results.push({
        id: suite.id,
        milestone: suite.milestone,
        name: suite.name,
        status: 'fail',
        duration_ms: durationMs,
        thresholds: cloneMetrics(suite.thresholds),
        metrics: {},
        checks: [
          {
            id: 'unhandled-error',
            name: 'Suite execution threw an unhandled exception',
            status: 'fail',
            detail,
          },
        ],
      });
    }
  }

  return aggregateScorecard(results, { generatedAt, gitSha, nodeVersion });
}

function compareKeys(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function formatMetricValue(value: EvalMetricValue): string {
  return value === null ? 'null' : String(value);
}

function escapeTableCell(value: string): string {
  return value.replaceAll('|', '\\|').replaceAll('\n', ' ');
}

function formatStatusUpper(status: EvalSuiteStatus): string {
  return status.toUpperCase();
}

function toReportRelativeHref(artifact: string): string {
  const reportPrefix = 'docs/eval-results/';
  return artifact.startsWith(reportPrefix) ? artifact.slice(reportPrefix.length) : artifact;
}

function formatMetricsSummary(suite: EvalSuiteResult): string {
  const keys = Object.keys(suite.metrics).sort(compareKeys);
  if (keys.length === 0) {
    return suite.status === 'pending' ? '_Pending milestone implementation_' : '_None recorded_';
  }
  return keys
    .map((key) => {
      const rawValue = suite.metrics[key] ?? null;
      return `${escapeTableCell(key)}=${escapeTableCell(formatMetricValue(rawValue))}`;
    })
    .join(', ');
}

function formatThresholdsLine(thresholds: Readonly<Record<string, EvalMetricValue>>): string {
  const keys = Object.keys(thresholds).sort(compareKeys);
  if (keys.length === 0) {
    return '_None_';
  }
  return keys
    .map((key) => `\`${key}=${formatMetricValue(thresholds[key] ?? null)}\``)
    .join(', ');
}

export function renderEvalReportMarkdown(scorecard: EvalScorecard): string {
  const { summary } = scorecard;
  const lines: string[] = [
    '# Turn20 — Automated Evaluation Scorecard',
    '',
    `- **Commit:** \`${scorecard.git_sha}\``,
    `- **Milestone:** \`${scorecard.milestone}\``,
    `- **Status:** \`${summary.overall_status}\``,
    `- **Generated:** \`${scorecard.generated_at}\``,
    `- **Runtime:** \`${scorecard.node_version}\``,
    `- **Summary:** ${String(summary.passed)} passed, ${String(summary.failed)} failed, ${String(summary.pending)} pending (${String(summary.total_suites)} total)`,
    '',
    '| Suite ID | Milestone | Status | Duration | Key Recorded Metrics |',
    '| :--- | :---: | :---: | ---: | :--- |',
  ];

  for (const suite of scorecard.suites) {
    lines.push(
      `| \`${suite.id}\` | ${suite.milestone} | ${formatStatusUpper(suite.status)} | ${String(suite.duration_ms)} ms | ${formatMetricsSummary(suite)} |`,
    );
  }

  lines.push('', '## Suite Details & Check Ledger');

  for (const suite of scorecard.suites) {
    lines.push(
      '',
      `### \`${suite.id}\` — ${suite.name}`,
      '',
      `- **Milestone:** ${suite.milestone} · **Status:** ${formatStatusUpper(suite.status)} · **Duration:** ${String(suite.duration_ms)} ms`,
      `- **Thresholds:** ${formatThresholdsLine(suite.thresholds)}`,
    );

    if (suite.checks.length === 0) {
      lines.push('- _No checks recorded yet._');
    } else {
      for (const check of suite.checks) {
        const suffix = check.detail !== undefined ? `: ${check.detail}` : '';
        lines.push(`- [${formatStatusUpper(check.status)}] **${check.name}** (\`${check.id}\`)${suffix}`);
      }
    }

    if (suite.artifacts !== undefined && suite.artifacts.length > 0) {
      const links = suite.artifacts
        .map((artifact) => `[${artifact}](${toReportRelativeHref(artifact)})`)
        .join(', ');
      lines.push(`- **Artifacts:** ${links}`);
    }
  }

  return `${lines.join('\n')}\n`;
}
