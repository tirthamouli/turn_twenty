import fs from 'node:fs';
import path from 'node:path';
import {
  applyMoves,
  createClassicPresetCube,
  createSolvedCube,
  isSolved,
  parseMoves,
} from '../src/core';
import { OPTIMAL_WASM_TIERS } from '../src/solvers';
import type { EvalCheckResult, EvalMetricValue, EvalSuiteRunOutput } from './types';

export interface M5BrowserE2eEvalOptions {
  readonly repoRoot?: string;
  readonly resultsPath?: string;
}

const EXPECTED_SCHEMA_VERSION = 1;
const EXPECTED_DESKTOP_WIDTH = 1440;
const EXPECTED_DESKTOP_HEIGHT = 900;
const EXPECTED_MOBILE_WIDTH = 390;
const EXPECTED_MOBILE_HEIGHT = 844;
const MIN_SCRAMBLE_MENU_ITEMS = 6;
const MIN_TOUCH_TARGET_PX = 48;
const MIN_MOBILE_FOCUS_UNOBSTRUCTED_PCT = 83;

const REQUIRED_UX_BOOLEANS: readonly string[] = [
  'tour_auto_opened',
  'tour_step_flow_verified',
  'tour_keyboard_suppressed',
  'tour_replay_and_escape_verified',
  'tour_persisted_across_reload',
  'plain_english_default_verified',
  'dev_mode_toggle_verified',
  'custom_notation_keyboard_guard_verified',
  'comparison_card_verified',
  'playback_and_scrub_verified',
  'zero_native_scrollbars',
  'wcag_aa_contrast_pass',
  'non_overlapping_banners',
  'mobile_focus_mode_verified',
  'mobile_portrait_cube_unclipped',
  'm3_expressive_wavy_progress_verified',
  'live_telemetry_ticker_verified',
  'dev_validator_qa_nondestructive_verified',
];

const REQUIRED_SCREENSHOTS: readonly string[] = [
  'docs/eval-results/screenshots/desktop-dark-plain.png',
  'docs/eval-results/screenshots/desktop-light-dev.png',
  'docs/eval-results/screenshots/comparison-playback.png',
  'docs/eval-results/screenshots/mobile-dark-drawer.png',
  'docs/eval-results/screenshots/desktop-m3-wavy-telemetry.png',
  'docs/eval-results/screenshots/mobile-focus-playing.png',
];

const PNG_SIGNATURE: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

interface RequiredBenchmarkSpec {
  readonly name: string;
  readonly expectedExactHtm?: number;
  readonly expectedMaxHtm?: number;
}

const REQUIRED_BENCHMARKS: readonly RequiredBenchmarkSpec[] = [
  { name: 'sexy_move_4htm', expectedExactHtm: 4 },
  { name: 'checkerboard_6htm', expectedExactHtm: 6 },
  { name: 'easy_6move_scramble', expectedMaxHtm: 6 },
];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isPositiveFiniteNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0;
}

function isSafeRelativePath(repoRoot: string, candidate: string): boolean {
  if (
    candidate.length === 0 ||
    candidate.trim() !== candidate ||
    candidate.includes('\0') ||
    /^file:/i.test(candidate) ||
    /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(candidate) ||
    path.isAbsolute(candidate) ||
    candidate.startsWith('/') ||
    candidate.startsWith('\\')
  ) {
    return false;
  }
  const segments = candidate.split(/[\\/]+/);
  if (segments.some((segment) => segment === '..')) {
    return false;
  }
  const resolvedRoot = path.resolve(repoRoot);
  const resolvedTarget = path.resolve(resolvedRoot, candidate);
  const relativeFromRoot = path.relative(resolvedRoot, resolvedTarget);
  return (
    relativeFromRoot.length > 0 &&
    relativeFromRoot !== '..' &&
    !relativeFromRoot.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relativeFromRoot)
  );
}

function parseViewportDimensions(
  raw: unknown,
): { readonly width: number; readonly height: number } | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const match = /^(\d+)x(\d+)$/.exec(raw);
  if (match === null) {
    return null;
  }
  const widthStr = match[1];
  const heightStr = match[2];
  if (widthStr === undefined || heightStr === undefined) {
    return null;
  }
  const width = Number(widthStr);
  const height = Number(heightStr);
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width <= 0 || height <= 0) {
    return null;
  }
  return { width, height };
}

function hasValidPngSignature(filePath: string): { readonly ok: boolean; readonly detail?: string } {
  let fd: number | null = null;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) {
      return { ok: false, detail: 'not a regular file' };
    }
    if (stat.size <= PNG_SIGNATURE.length) {
      return { ok: false, detail: `size ${String(stat.size)} <= ${String(PNG_SIGNATURE.length)}` };
    }

    fd = fs.openSync(filePath, 'r');
    const header = Buffer.alloc(PNG_SIGNATURE.length);
    const bytesRead = fs.readSync(fd, header, 0, PNG_SIGNATURE.length, 0);
    if (bytesRead !== PNG_SIGNATURE.length) {
      return { ok: false, detail: `read only ${String(bytesRead)} header bytes` };
    }

    for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
      const actual = header[i];
      const expected = PNG_SIGNATURE[i];
      if (actual === undefined || expected === undefined || actual !== expected) {
        return { ok: false, detail: `PNG magic mismatch at byte ${String(i)}` };
      }
    }
    return { ok: true };
  } catch (error: unknown) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) };
  } finally {
    if (fd !== null) {
      fs.closeSync(fd);
    }
  }
}

function verifySchemaAndHostFacts(
  root: Record<string, unknown>,
  repoRoot: string,
): EvalCheckResult {
  const problems: string[] = [];

  if (root['schema_version'] !== EXPECTED_SCHEMA_VERSION) {
    problems.push(`schema_version=${String(root['schema_version'])} (expected 1)`);
  }

  const verifiedAt = root['verified_at'];
  if (!isNonEmptyString(verifiedAt) || Number.isNaN(Date.parse(verifiedAt))) {
    problems.push(`invalid verified_at=${String(verifiedAt)}`);
  }

  const origin = root['origin'];
  if (!isNonEmptyString(origin)) {
    problems.push(`invalid origin=${String(origin)}`);
  }

  const hostFacts = root['host_facts_verified'];
  if (!isPlainRecord(hostFacts)) {
    problems.push('missing host_facts_verified object');
  } else {
    const visited = hostFacts['visited_origins'];
    if (
      !Array.isArray(visited) ||
      visited.length === 0 ||
      !visited.every((entry: unknown) => isNonEmptyString(entry))
    ) {
      problems.push('visited_origins must be a non-empty array of non-empty strings');
    }

    const blocked = hostFacts['blocked_origins'];
    if (!Array.isArray(blocked) || blocked.length !== 0) {
      problems.push('blocked_origins must be an empty array');
    }

    const latestScreenshot = hostFacts['latest_screenshot'];
    if (!isNonEmptyString(latestScreenshot) || !isSafeRelativePath(repoRoot, latestScreenshot)) {
      problems.push(
        `latest_screenshot must be a safe non-empty relative path inside the repository (got ${String(latestScreenshot)})`,
      );
    }
  }

  return {
    id: 'e2e-schema-and-host-facts',
    name: 'Evidence JSON schema_version, timestamp, origin & BROWSER_HOST_FACTS verification',
    status: problems.length === 0 ? 'pass' : 'fail',
    detail:
      problems.length === 0
        ? `schema_version=1, verified_at=${String(verifiedAt)}, origin=${String(origin)}`
        : problems.join('; '),
  };
}

function verifyIsolation(root: Record<string, unknown>): {
  readonly check: EvalCheckResult;
  readonly crossOriginIsolated: boolean;
} {
  const problems: string[] = [];
  const isolation = root['isolation'];
  let crossOriginIsolated = false;

  if (!isPlainRecord(isolation)) {
    problems.push('missing isolation object');
  } else {
    crossOriginIsolated = isolation['cross_origin_isolated'] === true;
    if (!crossOriginIsolated) {
      problems.push(`cross_origin_isolated=${String(isolation['cross_origin_isolated'])}`);
    }
    if (isolation['coop_header'] !== 'same-origin') {
      problems.push(`coop_header=${String(isolation['coop_header'])}`);
    }
    if (isolation['coep_header'] !== 'require-corp') {
      problems.push(`coep_header=${String(isolation['coep_header'])}`);
    }
    if (isolation['shared_array_buffer_operational'] !== true) {
      problems.push(
        `shared_array_buffer_operational=${String(isolation['shared_array_buffer_operational'])}`,
      );
    }
  }

  return {
    crossOriginIsolated,
    check: {
      id: 'e2e-coop-coep-isolation',
      name: 'Cross-origin isolation, COOP/COEP headers & SharedArrayBuffer',
      status: problems.length === 0 ? 'pass' : 'fail',
      detail:
        problems.length === 0
          ? 'COOP=same-origin, COEP=require-corp, crossOriginIsolated=true, SharedArrayBuffer=true'
          : problems.join('; '),
    },
  };
}

function verifyZeroErrors(root: Record<string, unknown>): {
  readonly check: EvalCheckResult;
  readonly consoleErrors: number | null;
  readonly pageErrors: number | null;
  readonly webglErrors: number | null;
} {
  const problems: string[] = [];
  const errors = root['errors'];
  let consoleErrors: number | null = null;
  let pageErrors: number | null = null;
  let webglErrors: number | null = null;

  if (!isPlainRecord(errors)) {
    problems.push('missing errors object');
  } else {
    if (isFiniteNumber(errors['console_errors'])) {
      consoleErrors = errors['console_errors'];
    }
    if (isFiniteNumber(errors['page_errors'])) {
      pageErrors = errors['page_errors'];
    }
    if (isFiniteNumber(errors['webgl_errors'])) {
      webglErrors = errors['webgl_errors'];
    }

    if (consoleErrors !== 0) {
      problems.push(`console_errors=${String(errors['console_errors'])}`);
    }
    if (pageErrors !== 0) {
      problems.push(`page_errors=${String(errors['page_errors'])}`);
    }
    if (webglErrors !== 0) {
      problems.push(`webgl_errors=${String(errors['webgl_errors'])}`);
    }
  }

  return {
    consoleErrors,
    pageErrors,
    webglErrors,
    check: {
      id: 'e2e-zero-runtime-errors',
      name: 'Zero console, page, and WebGL runtime errors',
      status: problems.length === 0 ? 'pass' : 'fail',
      detail:
        problems.length === 0
          ? 'console_errors=0, page_errors=0, webgl_errors=0'
          : problems.join('; '),
    },
  };
}

function verifyWebglCanvas(root: Record<string, unknown>): {
  readonly check: EvalCheckResult;
  readonly rendered: boolean;
} {
  const problems: string[] = [];
  const canvas = root['webgl_canvas'];
  let rendered = false;

  if (!isPlainRecord(canvas)) {
    problems.push('missing webgl_canvas object');
  } else {
    rendered = canvas['rendered'] === true;
    const width = canvas['desktop_width_px'];
    const height = canvas['desktop_height_px'];

    if (!rendered) {
      problems.push(`rendered=${String(canvas['rendered'])}`);
    }
    if (
      !isFiniteNumber(width) ||
      !Number.isInteger(width) ||
      width !== EXPECTED_DESKTOP_WIDTH
    ) {
      problems.push(
        `desktop_width_px=${String(width)} (expected ${String(EXPECTED_DESKTOP_WIDTH)})`,
      );
    }
    if (
      !isFiniteNumber(height) ||
      !Number.isInteger(height) ||
      height !== EXPECTED_DESKTOP_HEIGHT
    ) {
      problems.push(
        `desktop_height_px=${String(height)} (expected ${String(EXPECTED_DESKTOP_HEIGHT)})`,
      );
    }
  }

  return {
    rendered,
    check: {
      id: 'e2e-webgl-canvas',
      name: 'Live WebGL canvas rendered with positive desktop viewport dimensions',
      status: problems.length === 0 ? 'pass' : 'fail',
      detail:
        problems.length === 0
          ? `rendered=true, viewport=${String(EXPECTED_DESKTOP_WIDTH)}x${String(EXPECTED_DESKTOP_HEIGHT)}`
          : problems.join('; '),
    },
  };
}

function verifyUxAndA11y(root: Record<string, unknown>): {
  readonly check: EvalCheckResult;
  readonly minTouchTargetPx: number | null;
  readonly wcagAaContrastPass: boolean;
  readonly zeroNativeScrollbars: boolean;
  readonly nonOverlappingBanners: boolean;
  readonly scrambleSplitMenuItems: number | null;
  readonly mobileFocusModeVerified: boolean;
  readonly mobileUnobstructedFocusPct: number | null;
  readonly mobilePortraitCubeUnclipped: boolean;
  readonly m3ExpressiveWavyProgressVerified: boolean;
  readonly liveTelemetryTickerVerified: boolean;
  readonly devValidatorQaNondestructiveVerified: boolean;
} {
  const problems: string[] = [];
  const ux = root['ux_and_a11y'];

  let minTouchTargetPx: number | null = null;
  let wcagAaContrastPass = false;
  let zeroNativeScrollbars = false;
  let nonOverlappingBanners = false;
  let scrambleSplitMenuItems: number | null = null;
  let mobileFocusModeVerified = false;
  let mobileUnobstructedFocusPct: number | null = null;
  let mobilePortraitCubeUnclipped = false;
  let m3ExpressiveWavyProgressVerified = false;
  let liveTelemetryTickerVerified = false;
  let devValidatorQaNondestructiveVerified = false;

  if (!isPlainRecord(ux)) {
    problems.push('missing ux_and_a11y object');
  } else {
    for (const key of REQUIRED_UX_BOOLEANS) {
      if (ux[key] !== true) {
        problems.push(`${key}=${String(ux[key])}`);
      }
    }

    wcagAaContrastPass = ux['wcag_aa_contrast_pass'] === true;
    zeroNativeScrollbars = ux['zero_native_scrollbars'] === true;
    nonOverlappingBanners = ux['non_overlapping_banners'] === true;
    mobileFocusModeVerified = ux['mobile_focus_mode_verified'] === true;
    mobilePortraitCubeUnclipped = ux['mobile_portrait_cube_unclipped'] === true;
    m3ExpressiveWavyProgressVerified = ux['m3_expressive_wavy_progress_verified'] === true;
    liveTelemetryTickerVerified = ux['live_telemetry_ticker_verified'] === true;
    devValidatorQaNondestructiveVerified = ux['dev_validator_qa_nondestructive_verified'] === true;

    const focusPct = ux['mobile_unobstructed_focus_pct'];
    if (isFiniteNumber(focusPct)) {
      mobileUnobstructedFocusPct = focusPct;
    }
    if (!isFiniteNumber(focusPct) || focusPct < MIN_MOBILE_FOCUS_UNOBSTRUCTED_PCT) {
      problems.push(
        `mobile_unobstructed_focus_pct=${String(focusPct)} (expected >= ${String(MIN_MOBILE_FOCUS_UNOBSTRUCTED_PCT)})`,
      );
    }

    const menuItems = ux['scramble_split_menu_items'];
    if (isFiniteNumber(menuItems)) {
      scrambleSplitMenuItems = menuItems;
    }
    if (!isFiniteNumber(menuItems) || menuItems < MIN_SCRAMBLE_MENU_ITEMS) {
      problems.push(
        `scramble_split_menu_items=${String(menuItems)} (expected >= ${String(MIN_SCRAMBLE_MENU_ITEMS)})`,
      );
    }

    const moveStripHeight = ux['move_strip_height_px'];
    if (!isPositiveFiniteNumber(moveStripHeight)) {
      problems.push(`move_strip_height_px=${String(moveStripHeight)} (expected > 0)`);
    }

    const touchTarget = ux['min_touch_target_px'];
    if (isFiniteNumber(touchTarget)) {
      minTouchTargetPx = touchTarget;
    }
    if (!isFiniteNumber(touchTarget) || touchTarget < MIN_TOUCH_TARGET_PX) {
      problems.push(
        `min_touch_target_px=${String(touchTarget)} (expected >= ${String(MIN_TOUCH_TARGET_PX)})`,
      );
    }
  }

  return {
    minTouchTargetPx,
    wcagAaContrastPass,
    zeroNativeScrollbars,
    nonOverlappingBanners,
    scrambleSplitMenuItems,
    mobileFocusModeVerified,
    mobileUnobstructedFocusPct,
    mobilePortraitCubeUnclipped,
    m3ExpressiveWavyProgressVerified,
    liveTelemetryTickerVerified,
    devValidatorQaNondestructiveVerified,
    check: {
      id: 'e2e-ux-and-a11y',
      name: 'All UX upgrades, M3E progress, Focus Mode, WCAG AA contrast, 48px targets & zero scrollbars',
      status: problems.length === 0 ? 'pass' : 'fail',
      detail:
        problems.length === 0
          ? `${String(REQUIRED_UX_BOOLEANS.length)}/${String(REQUIRED_UX_BOOLEANS.length)} UX/a11y flags true, menu_items=${String(scrambleSplitMenuItems)}, min_touch_target_px=${String(minTouchTargetPx)}, mobile_unobstructed_focus_pct=${String(mobileUnobstructedFocusPct)}`
          : problems.join('; '),
    },
  };
}

function verifyViewportAndBounds(
  geom: Record<string, unknown>,
  expectedWidth: number,
  expectedHeight: number,
  problems: string[],
): {
  readonly headerBottom: unknown;
  readonly bannerTop: unknown;
  readonly actionBottom: unknown;
  readonly toolbarTop: unknown;
  readonly viewportHeight: number;
} {
  const expectedViewport = `${String(expectedWidth)}x${String(expectedHeight)}`;
  const parsedViewport = parseViewportDimensions(geom['viewport']);
  if (parsedViewport === null) {
    problems.push(`viewport=${String(geom['viewport'])} (expected ${expectedViewport})`);
  } else if (parsedViewport.width !== expectedWidth || parsedViewport.height !== expectedHeight) {
    problems.push(`viewport=${String(geom['viewport'])} (expected ${expectedViewport})`);
  }

  const viewportWidth = parsedViewport?.width ?? expectedWidth;
  const viewportHeight = parsedViewport?.height ?? expectedHeight;

  const viewportWidthPx = geom['viewport_width_px'];
  if (viewportWidthPx !== undefined) {
    if (
      !isFiniteNumber(viewportWidthPx) ||
      !Number.isInteger(viewportWidthPx) ||
      viewportWidthPx !== viewportWidth
    ) {
      problems.push(
        `viewport_width_px=${JSON.stringify(viewportWidthPx)} (expected integer ${String(viewportWidth)})`,
      );
    }
  }

  const viewportHeightPx = geom['viewport_height_px'];
  if (viewportHeightPx !== undefined) {
    if (
      !isFiniteNumber(viewportHeightPx) ||
      !Number.isInteger(viewportHeightPx) ||
      viewportHeightPx !== viewportHeight
    ) {
      problems.push(
        `viewport_height_px=${JSON.stringify(viewportHeightPx)} (expected integer ${String(viewportHeight)})`,
      );
    }
  }

  const headerBottom = geom['header_bottom_px'];
  const bannerTop = geom['banner_top_px'];
  const actionBottom = geom['stage_action_bar_bottom_px'];
  const toolbarTop = geom['simulation_toolbar_top_px'];
  const toolbarBottom = geom['simulation_toolbar_bottom_px'];

  if (!isFiniteNumber(headerBottom) || !isFiniteNumber(bannerTop)) {
    problems.push('header_bottom_px and banner_top_px must be finite numbers');
  } else if (headerBottom < 0 || headerBottom >= bannerTop || bannerTop >= viewportHeight) {
    problems.push(
      `header/banner bounds invalid for viewport height ${String(viewportHeight)}: header_bottom_px=${String(headerBottom)}, banner_top_px=${String(bannerTop)}`,
    );
  }

  if (!isFiniteNumber(actionBottom) || !isFiniteNumber(toolbarTop)) {
    problems.push('stage_action_bar_bottom_px and simulation_toolbar_top_px must be finite numbers');
  } else if (actionBottom <= 0 || actionBottom >= toolbarTop || toolbarTop >= viewportHeight) {
    problems.push(
      `action_bar/toolbar bounds invalid for viewport height ${String(viewportHeight)}: stage_action_bar_bottom_px=${String(actionBottom)}, simulation_toolbar_top_px=${String(toolbarTop)}`,
    );
  }

  if (toolbarBottom !== undefined) {
    if (!isFiniteNumber(toolbarBottom) || !isFiniteNumber(toolbarTop)) {
      problems.push('simulation_toolbar_bottom_px and simulation_toolbar_top_px must be finite numbers');
    } else if (toolbarBottom <= toolbarTop || toolbarBottom > viewportHeight) {
      problems.push(
        `simulation_toolbar_bottom_px=${String(toolbarBottom)} out of bounds (expected > ${String(toolbarTop)} and <= ${String(viewportHeight)})`,
      );
    }
  }

  return { headerBottom, bannerTop, actionBottom, toolbarTop, viewportHeight };
}

function verifyDesktopGeometry(root: Record<string, unknown>): EvalCheckResult {
  const problems: string[] = [];
  const ux = root['ux_and_a11y'];
  const geom = isPlainRecord(ux) ? ux['desktop_geometry'] : undefined;
  let detail = '';

  if (!isPlainRecord(geom)) {
    problems.push('missing ux_and_a11y.desktop_geometry object');
  } else {
    const bounds = verifyViewportAndBounds(
      geom,
      EXPECTED_DESKTOP_WIDTH,
      EXPECTED_DESKTOP_HEIGHT,
      problems,
    );
    if (problems.length === 0) {
      detail = `header_bottom=${String(bounds.headerBottom)} < banner_top=${String(bounds.bannerTop)}, action_bottom=${String(bounds.actionBottom)} < toolbar_top=${String(bounds.toolbarTop)}`;
    }
  }

  return {
    id: 'e2e-desktop-geometry',
    name: 'Desktop (1440x900) non-overlapping banner & action-bar geometry',
    status: problems.length === 0 ? 'pass' : 'fail',
    detail: problems.length === 0 ? detail : problems.join('; '),
  };
}

function verifyMobileGeometry(root: Record<string, unknown>): EvalCheckResult {
  const problems: string[] = [];
  const ux = root['ux_and_a11y'];
  const geom = isPlainRecord(ux) ? ux['mobile_geometry'] : undefined;
  let detail = '';

  if (!isPlainRecord(geom)) {
    problems.push('missing ux_and_a11y.mobile_geometry object');
  } else {
    if (geom['dock_closed_on_load'] !== true) {
      problems.push(`dock_closed_on_load=${String(geom['dock_closed_on_load'])}`);
    }

    const bounds = verifyViewportAndBounds(
      geom,
      EXPECTED_MOBILE_WIDTH,
      EXPECTED_MOBILE_HEIGHT,
      problems,
    );

    const drawerHeight = geom['drawer_height_px'];
    const drawerMaxHeight = geom['drawer_max_height_px'];
    if (!isPositiveFiniteNumber(drawerHeight) || !isPositiveFiniteNumber(drawerMaxHeight)) {
      problems.push('drawer_height_px and drawer_max_height_px must be positive finite numbers');
    } else if (drawerHeight > drawerMaxHeight || drawerMaxHeight > bounds.viewportHeight) {
      problems.push(
        `drawer bounds invalid for viewport height ${String(bounds.viewportHeight)}: drawer_height_px=${String(drawerHeight)}, drawer_max_height_px=${String(drawerMaxHeight)}`,
      );
    }

    if (problems.length === 0) {
      detail = `dock_closed=true, header_bottom=${String(bounds.headerBottom)} < banner_top=${String(bounds.bannerTop)}, drawer=${String(drawerHeight)}/${String(drawerMaxHeight)}px`;
    }
  }

  return {
    id: 'e2e-mobile-geometry',
    name: 'Mobile (390x844) dock-closed, safe-zone & 76dvh drawer geometry',
    status: problems.length === 0 ? 'pass' : 'fail',
    detail: problems.length === 0 ? detail : problems.join('; '),
  };
}

function crossVerifyBenchmarkWithCore(
  name: string,
  scramble: string,
  solution: string,
  actualHtm: number,
): string | null {
  try {
    const solutionMoves = parseMoves(solution);
    if (solutionMoves.length !== actualHtm) {
      return `${name}: parsed solution length (${String(solutionMoves.length)}) !== actual_htm (${String(actualHtm)})`;
    }

    const initialState =
      scramble.toLowerCase() === 'checkerboard'
        ? createClassicPresetCube('checkerboard').state
        : applyMoves(createSolvedCube(), parseMoves(scramble));

    if (!isSolved(applyMoves(initialState, solutionMoves))) {
      return `${name}: applying solution "${solution}" to "${scramble}" did not solve the cube`;
    }
    return null;
  } catch (error: unknown) {
    return `${name}: core verification threw (${error instanceof Error ? error.message : String(error)})`;
  }
}

function verifyOptimalWasmBenchmarks(root: Record<string, unknown>): {
  readonly check: EvalCheckResult;
  readonly benchmarksVerified: number;
  readonly tiersVerifiedCount: number;
  readonly indexeddbCachedObserved: boolean;
  readonly browserCancelVerified: boolean;
} {
  const problems: string[] = [];
  const optimal = root['optimal_wasm'];
  let benchmarksVerified = 0;
  let tiersVerifiedCount = 0;
  let indexeddbCachedObserved = false;
  let browserCancelVerified = false;

  if (!isPlainRecord(optimal)) {
    problems.push('missing optimal_wasm object');
  } else {
    if (optimal['status'] !== 'pass') {
      problems.push(`optimal_wasm.status=${String(optimal['status'])}`);
    }
    if (optimal['tier'] !== 'cube48opt3') {
      problems.push(`optimal_wasm.tier=${String(optimal['tier'])} (expected cube48opt3)`);
    }

    const rawTiersVerified = optimal['tiers_verified'];
    const tiersSet = new Set<string>();
    if (
      !Array.isArray(rawTiersVerified) ||
      !rawTiersVerified.every((entry: unknown) => typeof entry === 'string')
    ) {
      problems.push('optimal_wasm.tiers_verified must be an array of tier strings');
    } else {
      for (const entry of rawTiersVerified) {
        tiersSet.add(entry);
      }
      for (const requiredTier of OPTIMAL_WASM_TIERS) {
        if (!tiersSet.has(requiredTier)) {
          problems.push(`tiers_verified missing required tier: ${requiredTier}`);
        }
      }
    }

    const rawTierResults = optimal['tier_results'];
    if (!isPlainRecord(rawTierResults)) {
      problems.push('missing optimal_wasm.tier_results object');
    } else {
      for (const requiredTier of OPTIMAL_WASM_TIERS) {
        const tierEntry = rawTierResults[requiredTier];
        if (!isPlainRecord(tierEntry)) {
          problems.push(`tier_results missing required tier: ${requiredTier}`);
          continue;
        }
        const tierProblemsBefore = problems.length;
        if (tierEntry['cold_start_verified'] !== true) {
          problems.push(
            `tier_results.${requiredTier}.cold_start_verified=${String(tierEntry['cold_start_verified'])}`,
          );
        }
        if (tierEntry['warm_start_verified'] !== true) {
          problems.push(
            `tier_results.${requiredTier}.warm_start_verified=${String(tierEntry['warm_start_verified'])}`,
          );
        }
        if (tierEntry['indexeddb_cached_observed'] !== true) {
          problems.push(
            `tier_results.${requiredTier}.indexeddb_cached_observed=${String(tierEntry['indexeddb_cached_observed'])}`,
          );
        }
        if (tierEntry['solve_verified'] !== true) {
          problems.push(
            `tier_results.${requiredTier}.solve_verified=${String(tierEntry['solve_verified'])}`,
          );
        }
        if (
          requiredTier === 'cube48opt3' &&
          tierEntry['init_progress_observed'] !== true
        ) {
          problems.push(
            `tier_results.cube48opt3.init_progress_observed=${String(tierEntry['init_progress_observed'])}`,
          );
        }
        if (problems.length === tierProblemsBefore && tiersSet.has(requiredTier)) {
          tiersVerifiedCount += 1;
        }
      }
    }

    if (optimal['cross_origin_isolated'] !== true) {
      problems.push(`cross_origin_isolated=${String(optimal['cross_origin_isolated'])}`);
    }
    indexeddbCachedObserved = optimal['indexeddb_cached_observed'] === true;
    if (!indexeddbCachedObserved) {
      problems.push(`indexeddb_cached_observed=${String(optimal['indexeddb_cached_observed'])}`);
    }
    if (optimal['benchmark_scrambles_optimal'] !== true) {
      problems.push(
        `benchmark_scrambles_optimal=${String(optimal['benchmark_scrambles_optimal'])}`,
      );
    }
    browserCancelVerified = optimal['browser_cancel_verified'] === true;
    if (!browserCancelVerified) {
      problems.push(`browser_cancel_verified=${String(optimal['browser_cancel_verified'])}`);
    }

    const rawBenchmarks = optimal['benchmarks'];
    if (!Array.isArray(rawBenchmarks)) {
      problems.push('optimal_wasm.benchmarks must be an array');
    } else {
      const byName = new Map<string, Record<string, unknown>>();
      for (const rawEntry of rawBenchmarks) {
        if (!isPlainRecord(rawEntry) || !isNonEmptyString(rawEntry['name'])) {
          problems.push('benchmark entry missing valid name');
          continue;
        }
        const entryName = rawEntry['name'];
        if (byName.has(entryName)) {
          problems.push(`duplicate benchmark entry: ${entryName}`);
          continue;
        }
        byName.set(entryName, rawEntry);

        if (rawEntry['verified_solved'] !== true) {
          problems.push(`${entryName}: verified_solved=${String(rawEntry['verified_solved'])}`);
        }
        if (rawEntry['is_provably_optimal'] !== true) {
          problems.push(
            `${entryName}: is_provably_optimal=${String(rawEntry['is_provably_optimal'])}`,
          );
        }
      }

      for (const spec of REQUIRED_BENCHMARKS) {
        const entry = byName.get(spec.name);
        if (entry === undefined) {
          problems.push(`missing required benchmark: ${spec.name}`);
          continue;
        }

        const actualHtm = entry['actual_htm'];
        if (!isFiniteNumber(actualHtm)) {
          problems.push(`${spec.name}: actual_htm must be a finite number`);
          continue;
        }

        let boundsOk = true;
        if (spec.expectedExactHtm !== undefined) {
          const expectedExact = entry['expected_exact_htm'];
          if (expectedExact !== spec.expectedExactHtm) {
            problems.push(
              `${spec.name}: expected_exact_htm=${String(expectedExact)} (expected ${String(spec.expectedExactHtm)})`,
            );
            boundsOk = false;
          } else if (actualHtm !== expectedExact) {
            problems.push(
              `${spec.name}: actual_htm=${String(actualHtm)} !== expected_exact_htm=${String(expectedExact)}`,
            );
            boundsOk = false;
          }
        }

        if (spec.expectedMaxHtm !== undefined) {
          const expectedMax = entry['expected_max_htm'];
          if (expectedMax !== spec.expectedMaxHtm) {
            problems.push(
              `${spec.name}: expected_max_htm=${String(expectedMax)} (expected ${String(spec.expectedMaxHtm)})`,
            );
            boundsOk = false;
          } else if (actualHtm > expectedMax) {
            problems.push(
              `${spec.name}: actual_htm=${String(actualHtm)} > expected_max_htm=${String(expectedMax)}`,
            );
            boundsOk = false;
          }
        }

        const rawSolution = entry['solution'];
        const rawScramble = entry['scramble'];
        let coreOk = true;
        if (!isNonEmptyString(rawScramble) || !isNonEmptyString(rawSolution)) {
          problems.push(`${spec.name}: scramble and solution must be non-empty strings`);
          coreOk = false;
        } else {
          const coreProblem = crossVerifyBenchmarkWithCore(
            spec.name,
            rawScramble,
            rawSolution,
            actualHtm,
          );
          if (coreProblem !== null) {
            problems.push(coreProblem);
            coreOk = false;
          }
        }

        if (
          boundsOk &&
          coreOk &&
          entry['verified_solved'] === true &&
          entry['is_provably_optimal'] === true
        ) {
          benchmarksVerified += 1;
        }
      }
    }
  }

  return {
    benchmarksVerified,
    tiersVerifiedCount,
    indexeddbCachedObserved,
    browserCancelVerified,
    check: {
      id: 'e2e-optimal-wasm-benchmarks',
      name: 'Live Chromium dual-tier Optimal WASM benchmarks, IDB cache & cancel verification',
      status: problems.length === 0 ? 'pass' : 'fail',
      detail:
        problems.length === 0
          ? `${String(tiersVerifiedCount)}/${String(OPTIMAL_WASM_TIERS.length)} tiers (${OPTIMAL_WASM_TIERS.join(' & ')}), ${String(benchmarksVerified)}/${String(REQUIRED_BENCHMARKS.length)} optimal benchmarks (Core-verified), IDB cache & cancel verified`
          : problems.join('; '),
    },
  };
}

function verifyProductionSubpathPreview(root: Record<string, unknown>): {
  readonly check: EvalCheckResult;
  readonly verified: boolean;
} {
  const problems: string[] = [];
  const preview = root['production_subpath_preview'];

  if (!isPlainRecord(preview)) {
    problems.push('missing production_subpath_preview object');
  } else {
    if (preview['base_path'] !== '/turn_twenty/') {
      problems.push(`base_path=${String(preview['base_path'])} (expected /turn_twenty/)`);
    }
    if (!isNonEmptyString(preview['preview_origin'])) {
      problems.push(`invalid preview_origin=${String(preview['preview_origin'])}`);
    }
    if (preview['cross_origin_isolated'] !== true) {
      problems.push(`cross_origin_isolated=${String(preview['cross_origin_isolated'])}`);
    }
    if (preview['wasm_assets_loaded_under_subpath'] !== true) {
      problems.push(
        `wasm_assets_loaded_under_subpath=${String(preview['wasm_assets_loaded_under_subpath'])}`,
      );
    }
    if (preview['coi_serviceworker_registered_or_headers_active'] !== true) {
      problems.push(
        `coi_serviceworker_registered_or_headers_active=${String(preview['coi_serviceworker_registered_or_headers_active'])}`,
      );
    }
    if (preview['console_errors'] !== 0) {
      problems.push(`console_errors=${String(preview['console_errors'])} (expected 0)`);
    }
  }

  return {
    verified: problems.length === 0,
    check: {
      id: 'e2e-production-subpath-preview',
      name: 'Production subpath preview (/turn_twenty/), COI & WASM loading verification',
      status: problems.length === 0 ? 'pass' : 'fail',
      detail:
        problems.length === 0
          ? 'base_path=/turn_twenty/, cross_origin_isolated=true, wasm_assets_loaded_under_subpath=true, coi_active=true, console_errors=0'
          : problems.join('; '),
    },
  };
}

function verifyProofScreenshots(
  root: Record<string, unknown>,
  repoRoot: string,
): {
  readonly check: EvalCheckResult;
  readonly screenshotsVerified: number;
  readonly artifacts: readonly string[];
} {
  const problems: string[] = [];
  const rawScreenshots = root['screenshots'];
  const verifiedArtifacts: string[] = [];

  if (!Array.isArray(rawScreenshots)) {
    problems.push('screenshots must be an array');
  } else {
    const seen = new Set<string>();
    for (const item of rawScreenshots) {
      if (typeof item !== 'string') {
        problems.push(`non-string screenshot entry: ${String(item)}`);
        continue;
      }
      if (seen.has(item)) {
        problems.push(`duplicate screenshot entry: ${item}`);
        continue;
      }
      seen.add(item);

      if (!isSafeRelativePath(repoRoot, item)) {
        problems.push(`unsafe screenshot path: ${item}`);
        continue;
      }

      const resolvedPath = path.resolve(repoRoot, item);
      const pngCheck = hasValidPngSignature(resolvedPath);
      if (!pngCheck.ok) {
        problems.push(`${item}: invalid PNG (${pngCheck.detail ?? 'unknown error'})`);
        continue;
      }

      verifiedArtifacts.push(item);
    }

    for (const requiredPath of REQUIRED_SCREENSHOTS) {
      if (!seen.has(requiredPath)) {
        problems.push(`missing required screenshot: ${requiredPath}`);
      }
    }
  }

  return {
    screenshotsVerified: verifiedArtifacts.length,
    artifacts: verifiedArtifacts,
    check: {
      id: 'e2e-proof-screenshots',
      name: 'All 6 proof screenshots exist, are non-empty, and pass PNG magic-byte validation',
      status: problems.length === 0 ? 'pass' : 'fail',
      detail:
        problems.length === 0
          ? `${String(verifiedArtifacts.length)}/${String(REQUIRED_SCREENSHOTS.length)} PNG screenshots verified`
          : problems.join('; '),
    },
  };
}

export function runM5BrowserE2eEval(options?: M5BrowserE2eEvalOptions): EvalSuiteRunOutput {
  const repoRoot = options?.repoRoot ?? process.cwd();
  const resultsPath = options?.resultsPath ?? path.join(repoRoot, 'evals', 'm5-e2e-results.json');

  if (!fs.existsSync(resultsPath)) {
    return {
      status: 'fail',
      metrics: {},
      checks: [
        {
          id: 'e2e-schema-and-host-facts',
          name: 'Evidence JSON schema_version, timestamp, origin & BROWSER_HOST_FACTS verification',
          status: 'fail',
          detail: `Missing M5 browser E2E evidence file: ${resultsPath}`,
        },
      ],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(resultsPath, 'utf8'));
  } catch (error: unknown) {
    return {
      status: 'fail',
      metrics: {},
      checks: [
        {
          id: 'e2e-schema-and-host-facts',
          name: 'Evidence JSON schema_version, timestamp, origin & BROWSER_HOST_FACTS verification',
          status: 'fail',
          detail: `Failed to parse JSON in ${resultsPath}: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
    };
  }

  if (!isPlainRecord(parsed)) {
    return {
      status: 'fail',
      metrics: {},
      checks: [
        {
          id: 'e2e-schema-and-host-facts',
          name: 'Evidence JSON schema_version, timestamp, origin & BROWSER_HOST_FACTS verification',
          status: 'fail',
          detail: `Expected JSON object root in ${resultsPath}`,
        },
      ],
    };
  }

  const schemaCheck = verifySchemaAndHostFacts(parsed, repoRoot);
  const isolation = verifyIsolation(parsed);
  const errors = verifyZeroErrors(parsed);
  const canvas = verifyWebglCanvas(parsed);
  const ux = verifyUxAndA11y(parsed);
  const desktopGeometry = verifyDesktopGeometry(parsed);
  const mobileGeometry = verifyMobileGeometry(parsed);
  const optimal = verifyOptimalWasmBenchmarks(parsed);
  const subpathPreview = verifyProductionSubpathPreview(parsed);
  const screenshots = verifyProofScreenshots(parsed, repoRoot);

  const checks: readonly EvalCheckResult[] = [
    schemaCheck,
    isolation.check,
    errors.check,
    canvas.check,
    ux.check,
    desktopGeometry,
    mobileGeometry,
    optimal.check,
    subpathPreview.check,
    screenshots.check,
  ];

  const metrics: Readonly<Record<string, EvalMetricValue>> = {
    console_errors: errors.consoleErrors,
    page_errors: errors.pageErrors,
    webgl_errors: errors.webglErrors,
    cross_origin_isolated: isolation.crossOriginIsolated,
    webgl_rendered: canvas.rendered,
    min_touch_target_px: ux.minTouchTargetPx,
    wcag_aa_contrast_pass: ux.wcagAaContrastPass,
    zero_native_scrollbars: ux.zeroNativeScrollbars,
    non_overlapping_banners: ux.nonOverlappingBanners,
    scramble_split_menu_items: ux.scrambleSplitMenuItems,
    mobile_focus_mode_verified: ux.mobileFocusModeVerified,
    mobile_unobstructed_focus_pct: ux.mobileUnobstructedFocusPct,
    mobile_portrait_cube_unclipped: ux.mobilePortraitCubeUnclipped,
    m3_expressive_wavy_progress_verified: ux.m3ExpressiveWavyProgressVerified,
    live_telemetry_ticker_verified: ux.liveTelemetryTickerVerified,
    dev_validator_qa_nondestructive_verified: ux.devValidatorQaNondestructiveVerified,
    optimal_tiers_verified: optimal.tiersVerifiedCount,
    optimal_benchmarks_verified: optimal.benchmarksVerified,
    indexeddb_cached_observed: optimal.indexeddbCachedObserved,
    browser_cancel_verified: optimal.browserCancelVerified,
    production_subpath_preview_verified: subpathPreview.verified,
    screenshots_verified: screenshots.screenshotsVerified,
  };

  const allPassed = checks.every((check) => check.status === 'pass');
  return {
    status: allPassed ? 'pass' : 'fail',
    metrics,
    checks,
    artifacts: screenshots.artifacts,
  };
}
