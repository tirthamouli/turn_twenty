#!/usr/bin/env node
/**
 * Zero-dependency fetch-and-verify script for pinned cs0x7f/cubeopt-wasm assets.
 *
 * Usage:
 *   node scripts/fetch-cubeopt-wasm.mjs [--verify-only] [--dir <path>]
 *
 * Exit codes:
 *   0 = pass
 *   1 = verification, fetch, or integrity failure
 *   2 = CLI usage error
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..');
const DEFAULT_ASSET_DIR = path.join(REPO_ROOT, 'public', 'wasm', 'cubeopt');
const MANIFEST_FILENAME = 'SHA256SUMS.json';

export const PINNED_REPOSITORY = 'cs0x7f/cubeopt-wasm';
export const PINNED_COMMIT = '1733d1f1ca0e7e7d9860d2b70662336ab4e6ff41';
export const PINNED_LICENSE = 'MIT';
export const PINNED_SOURCE_BASE_URL = `https://raw.githubusercontent.com/${PINNED_REPOSITORY}/${PINNED_COMMIT}`;

export const EXPECTED_ASSET_FILES = Object.freeze([
  'cube48opt1.mjs',
  'cube48opt1.wasm',
  'cube48opt3.mjs',
  'cube48opt3.wasm',
  'LICENSE',
]);

const EXPECTED_SORTED_ASSETS = [...EXPECTED_ASSET_FILES].sort();
const EXPECTED_SORTED_DIR_ENTRIES = [...EXPECTED_ASSET_FILES, MANIFEST_FILENAME].sort();
const EXPECTED_MANIFEST_KEYS = [
  'commit',
  'files',
  'license',
  'repository',
  'schemaVersion',
  'sourceBaseUrl',
];
const EXPECTED_ENTRY_KEYS = ['bytes', 'sha256'];

export const MAX_TOTAL_BYTES = 700 * 1024; // 716800
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const FORBIDDEN_TIER_RE = /cube48opt[24]/i;

class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function sameStringArray(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function serializeManifest(manifest) {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

function buildManifest(buffersByName) {
  const files = {};
  for (const filename of EXPECTED_ASSET_FILES) {
    const buffer = buffersByName.get(filename);
    if (!buffer) {
      throw new Error(`Internal error: missing downloaded buffer for ${filename}`);
    }
    files[filename] = {
      sha256: sha256Hex(buffer),
      bytes: buffer.byteLength,
    };
  }
  return {
    schemaVersion: 1,
    repository: PINNED_REPOSITORY,
    commit: PINNED_COMMIT,
    license: PINNED_LICENSE,
    sourceBaseUrl: PINNED_SOURCE_BASE_URL,
    files,
  };
}

function validateManifestObject(parsed, manifestPath) {
  if (!isPlainObject(parsed)) {
    throw new Error(`Manifest at ${manifestPath} must be a JSON object.`);
  }

  const topKeys = Object.keys(parsed).sort();
  if (!sameStringArray(topKeys, EXPECTED_MANIFEST_KEYS)) {
    throw new Error(
      `Manifest keys mismatch in ${manifestPath}: expected [${EXPECTED_MANIFEST_KEYS.join(', ')}], got [${topKeys.join(', ')}].`,
    );
  }

  if (parsed.schemaVersion !== 1) {
    throw new Error(
      `Invalid schemaVersion in ${manifestPath}: expected 1, got ${String(parsed.schemaVersion)}.`,
    );
  }
  if (parsed.repository !== PINNED_REPOSITORY) {
    throw new Error(
      `Pinned repository mismatch in ${manifestPath}: expected "${PINNED_REPOSITORY}", got "${String(parsed.repository)}".`,
    );
  }
  if (parsed.commit !== PINNED_COMMIT) {
    throw new Error(
      `Pinned commit mismatch in ${manifestPath}: expected "${PINNED_COMMIT}", got "${String(parsed.commit)}".`,
    );
  }
  if (parsed.license !== PINNED_LICENSE) {
    throw new Error(
      `Pinned license mismatch in ${manifestPath}: expected "${PINNED_LICENSE}", got "${String(parsed.license)}".`,
    );
  }
  if (parsed.sourceBaseUrl !== PINNED_SOURCE_BASE_URL) {
    throw new Error(
      `Pinned sourceBaseUrl mismatch in ${manifestPath}: expected "${PINNED_SOURCE_BASE_URL}", got "${String(parsed.sourceBaseUrl)}".`,
    );
  }

  if (!isPlainObject(parsed.files)) {
    throw new Error(`Manifest "files" field in ${manifestPath} must be a JSON object.`);
  }

  const fileKeys = Object.keys(parsed.files).sort();
  const forbiddenKeys = fileKeys.filter((name) => FORBIDDEN_TIER_RE.test(name));
  if (forbiddenKeys.length > 0) {
    throw new Error(
      `Forbidden cubeopt tier entry in ${manifestPath}: ${forbiddenKeys.join(', ')}.`,
    );
  }
  if (!sameStringArray(fileKeys, EXPECTED_SORTED_ASSETS)) {
    throw new Error(
      `Manifest "files" key mismatch in ${manifestPath}: expected [${EXPECTED_SORTED_ASSETS.join(', ')}], got [${fileKeys.join(', ')}].`,
    );
  }

  for (const filename of EXPECTED_ASSET_FILES) {
    const entry = parsed.files[filename];
    if (!isPlainObject(entry)) {
      throw new Error(`Invalid manifest entry for "${filename}" in ${manifestPath}: expected object.`);
    }
    const entryKeys = Object.keys(entry).sort();
    if (!sameStringArray(entryKeys, EXPECTED_ENTRY_KEYS)) {
      throw new Error(
        `Invalid manifest keys for "${filename}" in ${manifestPath}: expected [${EXPECTED_ENTRY_KEYS.join(', ')}], got [${entryKeys.join(', ')}].`,
      );
    }
    if (typeof entry.sha256 !== 'string' || !SHA256_HEX_RE.test(entry.sha256)) {
      throw new Error(
        `Invalid sha256 digest for "${filename}" in ${manifestPath}: expected 64-character lowercase hex string.`,
      );
    }
    if (typeof entry.bytes !== 'number' || !Number.isSafeInteger(entry.bytes) || entry.bytes <= 0) {
      throw new Error(
        `Invalid byte length for "${filename}" in ${manifestPath}: expected positive integer.`,
      );
    }
  }

  return parsed;
}

function readAndValidateManifest(manifestPath) {
  let manifestStat;
  try {
    manifestStat = fs.lstatSync(manifestPath);
  } catch {
    throw new Error(`Missing manifest file: ${manifestPath}`);
  }
  if (!manifestStat.isFile()) {
    throw new Error(`Manifest path is not a regular file: ${manifestPath}`);
  }

  const raw = fs.readFileSync(manifestPath, 'utf8');
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Malformed JSON in ${manifestPath}: ${msg}`);
  }

  const manifest = validateManifestObject(parsed, manifestPath);
  return { manifest, byteLength: Buffer.byteLength(raw, 'utf8') };
}

export function verifyAssetsOffline(targetDir = DEFAULT_ASSET_DIR) {
  const resolvedDir = path.resolve(targetDir);
  const manifestPath = path.join(resolvedDir, MANIFEST_FILENAME);

  // (1) Target directory and SHA256SUMS.json exist and parse as JSON
  let dirStat;
  try {
    dirStat = fs.statSync(resolvedDir);
  } catch {
    throw new Error(`Target asset directory does not exist: ${resolvedDir}`);
  }
  if (!dirStat.isDirectory()) {
    throw new Error(`Target asset path is not a directory: ${resolvedDir}`);
  }

  // (2) & (3) Manifest schema, pinned constants, exact 5 files, valid hashes and sizes
  const { manifest, byteLength: manifestBytes } = readAndValidateManifest(manifestPath);

  // (4) Exact regular-file directory inventory (no extra files, subdirs, symlinks, or opt2/opt4)
  const dirents = fs.readdirSync(resolvedDir, { withFileTypes: true });
  for (const dirent of dirents) {
    if (FORBIDDEN_TIER_RE.test(dirent.name)) {
      throw new Error(
        `Forbidden cubeopt tier file present in ${resolvedDir}: ${dirent.name}`,
      );
    }
    if (!dirent.isFile()) {
      throw new Error(
        `Unexpected non-regular entry in ${resolvedDir}: ${dirent.name}`,
      );
    }
  }

  const actualNames = dirents.map((entry) => entry.name).sort();
  if (!sameStringArray(actualNames, EXPECTED_SORTED_DIR_ENTRIES)) {
    const missing = EXPECTED_SORTED_DIR_ENTRIES.filter((n) => !actualNames.includes(n));
    const extra = actualNames.filter((n) => !EXPECTED_SORTED_DIR_ENTRIES.includes(n));
    const details = [];
    if (missing.length > 0) details.push(`missing=[${missing.join(', ')}]`);
    if (extra.length > 0) details.push(`extra=[${extra.join(', ')}]`);
    throw new Error(
      `Directory inventory mismatch in ${resolvedDir}: ${details.join(' ')}.`,
    );
  }

  // (5) Exact byte length and SHA-256 verification for every expected file
  let totalAssetBytes = 0;
  for (const filename of EXPECTED_ASSET_FILES) {
    const filePath = path.join(resolvedDir, filename);
    const expected = manifest.files[filename];
    const buffer = fs.readFileSync(filePath);

    if (buffer.byteLength !== expected.bytes) {
      throw new Error(
        `Byte length mismatch for "${filename}": expected ${expected.bytes}, got ${buffer.byteLength}.`,
      );
    }

    const actualSha256 = sha256Hex(buffer);
    if (actualSha256 !== expected.sha256) {
      throw new Error(
        `SHA-256 mismatch for "${filename}": expected ${expected.sha256}, got ${actualSha256}.`,
      );
    }

    totalAssetBytes += buffer.byteLength;
  }

  // (6) Total footprint budget (< 700 KB) for both 5 assets and full directory
  if (totalAssetBytes >= MAX_TOTAL_BYTES) {
    throw new Error(
      `Vendored asset footprint exceeds budget: ${totalAssetBytes} bytes >= ${MAX_TOTAL_BYTES} bytes.`,
    );
  }

  const totalDirBytes = totalAssetBytes + manifestBytes;
  if (totalDirBytes >= MAX_TOTAL_BYTES) {
    throw new Error(
      `Total directory footprint (including ${MANIFEST_FILENAME}) exceeds budget: ${totalDirBytes} bytes >= ${MAX_TOTAL_BYTES} bytes.`,
    );
  }

  return {
    targetDir: resolvedDir,
    filesVerified: EXPECTED_ASSET_FILES.length,
    totalAssetBytes,
    totalDirBytes,
    manifest,
  };
}

async function fetchPinnedAsset(filename) {
  const url = `${PINNED_SOURCE_BASE_URL}/${filename}`;
  let response;
  try {
    response = await globalThis.fetch(url, { redirect: 'follow' });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Network failure while fetching ${url}: ${msg}`);
  }

  if (!response.ok) {
    throw new Error(
      `HTTP ${response.status} ${response.statusText} while fetching ${url}.`,
    );
  }

  const arrayBuffer = await response.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  if (buffer.byteLength === 0) {
    throw new Error(`Received empty payload (0 bytes) from ${url}.`);
  }
  return buffer;
}

export async function fetchAndVerifyAssets(targetDir = DEFAULT_ASSET_DIR) {
  const resolvedDir = path.resolve(targetDir);
  const manifestPath = path.join(resolvedDir, MANIFEST_FILENAME);

  const hasExistingManifest = fs.existsSync(manifestPath);
  const existingManifestInfo = hasExistingManifest
    ? readAndValidateManifest(manifestPath)
    : null;

  const buffersByName = new Map();
  let totalAssetBytes = 0;

  for (const filename of EXPECTED_ASSET_FILES) {
    const buffer = await fetchPinnedAsset(filename);
    totalAssetBytes += buffer.byteLength;
    if (totalAssetBytes >= MAX_TOTAL_BYTES) {
      throw new Error(
        `Downloaded asset footprint exceeds budget: ${totalAssetBytes} bytes >= ${MAX_TOTAL_BYTES} bytes.`,
      );
    }
    buffersByName.set(filename, buffer);
  }

  if (existingManifestInfo !== null) {
    const { manifest: existing, byteLength: existingManifestBytes } = existingManifestInfo;
    if (totalAssetBytes + existingManifestBytes >= MAX_TOTAL_BYTES) {
      throw new Error(
        `Total footprint (assets + existing ${MANIFEST_FILENAME}) exceeds budget: ${totalAssetBytes + existingManifestBytes} bytes >= ${MAX_TOTAL_BYTES} bytes.`,
      );
    }

    for (const filename of EXPECTED_ASSET_FILES) {
      const buffer = buffersByName.get(filename);
      const expected = existing.files[filename];
      if (buffer.byteLength !== expected.bytes) {
        throw new Error(
          `Downloaded byte length mismatch for "${filename}": manifest expects ${expected.bytes}, fetched ${buffer.byteLength}.`,
        );
      }
      const actualSha256 = sha256Hex(buffer);
      if (actualSha256 !== expected.sha256) {
        throw new Error(
          `Downloaded SHA-256 mismatch for "${filename}": manifest expects ${expected.sha256}, fetched ${actualSha256}.`,
        );
      }
    }

    fs.mkdirSync(resolvedDir, { recursive: true });
    for (const filename of EXPECTED_ASSET_FILES) {
      fs.writeFileSync(path.join(resolvedDir, filename), buffersByName.get(filename));
    }
  } else {
    const manifest = buildManifest(buffersByName);
    const serialized = serializeManifest(manifest);
    const manifestBytes = Buffer.byteLength(serialized, 'utf8');
    if (totalAssetBytes + manifestBytes >= MAX_TOTAL_BYTES) {
      throw new Error(
        `Total footprint (assets + generated ${MANIFEST_FILENAME}) exceeds budget: ${totalAssetBytes + manifestBytes} bytes >= ${MAX_TOTAL_BYTES} bytes.`,
      );
    }

    fs.mkdirSync(resolvedDir, { recursive: true });
    for (const filename of EXPECTED_ASSET_FILES) {
      fs.writeFileSync(path.join(resolvedDir, filename), buffersByName.get(filename));
    }
    fs.writeFileSync(manifestPath, serialized, 'utf8');
  }

  return verifyAssetsOffline(resolvedDir);
}

function parseCliArgs(argv) {
  let verifyOnly = false;
  let dir = DEFAULT_ASSET_DIR;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--verify-only') {
      verifyOnly = true;
    } else if (arg === '--dir') {
      const next = argv[++i];
      if (!next || next.trim() === '' || next.startsWith('-')) {
        throw new UsageError('Missing or invalid path value for --dir.');
      }
      dir = next;
    } else {
      throw new UsageError(`Unknown argument: ${arg}`);
    }
  }

  return { verifyOnly, dir };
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
  (async () => {
    try {
      const { verifyOnly, dir } = parseCliArgs(process.argv.slice(2));
      const result = verifyOnly
        ? verifyAssetsOffline(dir)
        : await fetchAndVerifyAssets(dir);
      const modeLabel = verifyOnly ? 'verify-only' : 'fetch+verify';
      console.log(
        `[fetch-cubeopt-wasm] OK (${modeLabel}): ${result.filesVerified} files verified in ${result.targetDir} (assets=${result.totalAssetBytes} B, total=${result.totalDirBytes} B < ${MAX_TOTAL_BYTES} B, commit=${PINNED_COMMIT}).`,
      );
      process.exitCode = 0;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[fetch-cubeopt-wasm] ERROR: ${msg}`);
      process.exitCode = err instanceof UsageError ? 2 : 1;
    }
  })();
}
