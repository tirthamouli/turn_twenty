export type EvalMilestone = 'M0' | 'M1' | 'M2' | 'M3' | 'M4' | 'M5';

export type EvalSuiteMilestone = 'M1' | 'M2' | 'M3' | 'M5';

export type EvalSuiteId =
  | 'm1-core'
  | 'm2-playback-drift'
  | 'm3-fast-kociemba'
  | 'm3-optimal-wasm'
  | 'm5-browser-e2e';

export type EvalSuiteStatus = 'pass' | 'fail' | 'pending';

export type EvalOverallStatus = 'PASS' | 'FAIL' | 'IN_PROGRESS';

export type EvalMetricValue = string | number | boolean | null;

export interface EvalCheckResult {
  readonly id: string;
  readonly name: string;
  readonly status: EvalSuiteStatus;
  readonly detail?: string;
}

export interface EvalSuiteResult {
  readonly id: EvalSuiteId;
  readonly milestone: EvalSuiteMilestone;
  readonly name: string;
  readonly status: EvalSuiteStatus;
  readonly duration_ms: number;
  readonly thresholds: Readonly<Record<string, EvalMetricValue>>;
  readonly metrics: Readonly<Record<string, EvalMetricValue>>;
  readonly checks: readonly EvalCheckResult[];
  readonly artifacts?: readonly string[];
}

export interface EvalScorecardSummary {
  readonly total_suites: number;
  readonly passed: number;
  readonly failed: number;
  readonly pending: number;
  readonly overall_status: EvalOverallStatus;
}

export interface EvalScorecard {
  readonly schema_version: 1;
  readonly project: 'turn_twenty';
  readonly generated_at: string;
  readonly git_sha: string;
  readonly node_version: string;
  readonly milestone: EvalMilestone;
  readonly summary: EvalScorecardSummary;
  readonly suites: readonly EvalSuiteResult[];
}

export interface EvalSuiteRunOutput {
  readonly status: EvalSuiteStatus;
  readonly metrics: Readonly<Record<string, EvalMetricValue>>;
  readonly checks: readonly EvalCheckResult[];
  readonly artifacts?: readonly string[];
}

export type EvalSuiteRunner = () => EvalSuiteRunOutput | Promise<EvalSuiteRunOutput>;

export interface EvalSuiteDefinition {
  readonly id: EvalSuiteId;
  readonly milestone: EvalSuiteMilestone;
  readonly name: string;
  readonly thresholds: Readonly<Record<string, EvalMetricValue>>;
  readonly run?: EvalSuiteRunner;
}

export interface ScorecardMetadata {
  readonly generatedAt: string;
  readonly gitSha: string;
  readonly nodeVersion: string;
}

export interface RunEvalsOptions {
  readonly suites?: readonly EvalSuiteDefinition[];
  readonly generatedAt?: string;
  readonly gitSha?: string;
  readonly nodeVersion?: string;
  readonly nowMs?: () => number;
}
