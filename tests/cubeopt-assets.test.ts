import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const ASSET_DIR = path.join(REPO_ROOT, 'public', 'wasm', 'cubeopt');
const MANIFEST_FILENAME = 'SHA256SUMS.json';
const MANIFEST_PATH = path.join(ASSET_DIR, MANIFEST_FILENAME);
const SCRIPT_PATH = path.join(REPO_ROOT, 'scripts', 'fetch-cubeopt-wasm.mjs');

const EXPECTED_REPOSITORY = 'cs0x7f/cubeopt-wasm';
const EXPECTED_COMMIT = '1733d1f1ca0e7e7d9860d2b70662336ab4e6ff41';
const EXPECTED_LICENSE = 'MIT';
const EXPECTED_SOURCE_BASE_URL = `https://raw.githubusercontent.com/${EXPECTED_REPOSITORY}/${EXPECTED_COMMIT}`;

const EXPECTED_ASSET_FILES = [
  'cube48opt1.mjs',
  'cube48opt1.wasm',
  'cube48opt3.mjs',
  'cube48opt3.wasm',
  'LICENSE',
] as const;

type ExpectedAssetFile = (typeof EXPECTED_ASSET_FILES)[number];

const EXPECTED_SORTED_ASSET_FILES = [...EXPECTED_ASSET_FILES].sort();
const EXPECTED_SORTED_DIR_ENTRIES = [
  'LICENSE',
  'SHA256SUMS.json',
  'cube48opt1.mjs',
  'cube48opt1.wasm',
  'cube48opt3.mjs',
  'cube48opt3.wasm',
];

const MAX_TOTAL_BYTES = 700 * 1024; // 716800
const WASM_V1_MAGIC = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;
const FORBIDDEN_TIER_RE = /cube48opt[24]/i;

interface ManifestFileEntry {
  sha256: string;
  bytes: number;
}

interface Sha256Manifest {
  schemaVersion: number;
  repository: string;
  commit: string;
  license: string;
  sourceBaseUrl: string;
  files: Record<string, ManifestFileEntry>;
}

interface CliRunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
}

const tempDirs: string[] = [];

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sha256Hex(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function createSyntheticAssetBuffers(
  overrides: Partial<Record<ExpectedAssetFile, Buffer>> = {},
): Record<ExpectedAssetFile, Buffer> {
  const base: Record<ExpectedAssetFile, Buffer> = {
    'cube48opt1.mjs': Buffer.from(
      `export default function createCube48Opt1() {\n  return { tier: 'opt1' };\n}\n// ${'a'.repeat(1080)}\n`,
      'utf8',
    ),
    'cube48opt1.wasm': Buffer.from([
      0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
      0x00, 0x08, 0x04, 0x6e, 0x61, 0x6d, 0x65, 0x02,
    ]),
    'cube48opt3.mjs': Buffer.from(
      `export default function createCube48Opt3() {\n  return { tier: 'opt3' };\n}\n// ${'b'.repeat(1080)}\n`,
      'utf8',
    ),
    'cube48opt3.wasm': Buffer.from([
      0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
      0x00, 0x0a, 0x04, 0x6e, 0x61, 0x6d, 0x65, 0x02,
      0x01, 0x00,
    ]),
    LICENSE: Buffer.from(
      'MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software.\n',
      'utf8',
    ),
  };

  for (const filename of EXPECTED_ASSET_FILES) {
    const override = overrides[filename];
    if (override !== undefined) {
      base[filename] = override;
    }
  }

  return base;
}

function buildManifestFromBuffers(
  buffers: Record<ExpectedAssetFile, Buffer>,
): Sha256Manifest {
  const files: Record<string, ManifestFileEntry> = {};
  for (const filename of EXPECTED_ASSET_FILES) {
    const buf = buffers[filename];
    files[filename] = {
      sha256: sha256Hex(buf),
      bytes: buf.byteLength,
    };
  }
  return {
    schemaVersion: 1,
    repository: EXPECTED_REPOSITORY,
    commit: EXPECTED_COMMIT,
    license: EXPECTED_LICENSE,
    sourceBaseUrl: EXPECTED_SOURCE_BASE_URL,
    files,
  };
}

function createSyntheticFixtureDir(
  overrides: Partial<Record<ExpectedAssetFile, Buffer>> = {},
): {
  dir: string;
  buffers: Record<ExpectedAssetFile, Buffer>;
  manifest: Sha256Manifest;
} {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'turn20-cubeopt-'));
  tempDirs.push(dir);

  const buffers = createSyntheticAssetBuffers(overrides);
  const manifest = buildManifestFromBuffers(buffers);

  for (const filename of EXPECTED_ASSET_FILES) {
    fs.writeFileSync(path.join(dir, filename), buffers[filename]);
  }
  fs.writeFileSync(
    path.join(dir, MANIFEST_FILENAME),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );

  return { dir, buffers, manifest };
}

function runFetchScript(args: readonly string[], cwd?: string): CliRunResult {
  expect(
    fs.existsSync(SCRIPT_PATH),
    `Expected CLI script at ${SCRIPT_PATH}`,
  ).toBe(true);

  const res = spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
    cwd: cwd ?? REPO_ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (res.error !== undefined) {
    throw res.error;
  }

  return {
    exitCode: res.status,
    stdout: res.stdout,
    stderr: res.stderr,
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

describe('public/wasm/cubeopt vendored assets and manifest', () => {
  it('T1: contains the exact vendored inventory with zero cube48opt2/cube48opt4 or stray files', () => {
    expect(fs.existsSync(ASSET_DIR), `Missing asset directory: ${ASSET_DIR}`).toBe(true);
    expect(fs.statSync(ASSET_DIR).isDirectory()).toBe(true);

    const dirents = fs.readdirSync(ASSET_DIR, { withFileTypes: true });
    for (const dirent of dirents) {
      expect(
        dirent.isFile(),
        `Expected regular file in ${ASSET_DIR}, got ${dirent.name}`,
      ).toBe(true);
    }

    const sortedNames = dirents.map((entry) => entry.name).sort();
    expect(sortedNames).toEqual(EXPECTED_SORTED_DIR_ENTRIES);

    const forbiddenEntries = sortedNames.filter((name) => FORBIDDEN_TIER_RE.test(name));
    expect(forbiddenEntries).toEqual([]);
  });

  it('T2: SHA256SUMS.json matches the exact pinned schema and metadata', () => {
    expect(fs.existsSync(MANIFEST_PATH), `Missing manifest: ${MANIFEST_PATH}`).toBe(true);

    const raw = fs.readFileSync(MANIFEST_PATH, 'utf8');
    expect(raw.endsWith('\n')).toBe(true);

    const parsed: unknown = JSON.parse(raw);
    expect(isPlainObject(parsed)).toBe(true);
    if (!isPlainObject(parsed)) return;

    expect(Object.keys(parsed).sort()).toEqual([
      'commit',
      'files',
      'license',
      'repository',
      'schemaVersion',
      'sourceBaseUrl',
    ]);
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.repository).toBe(EXPECTED_REPOSITORY);
    expect(parsed.commit).toBe(EXPECTED_COMMIT);
    expect(parsed.license).toBe(EXPECTED_LICENSE);
    expect(parsed.sourceBaseUrl).toBe(EXPECTED_SOURCE_BASE_URL);

    expect(isPlainObject(parsed.files)).toBe(true);
    if (!isPlainObject(parsed.files)) return;

    const fileKeys = Object.keys(parsed.files).sort();
    expect(fileKeys).toEqual(EXPECTED_SORTED_ASSET_FILES);
    expect(fileKeys).not.toContain(MANIFEST_FILENAME);
    expect(fileKeys.filter((name) => FORBIDDEN_TIER_RE.test(name))).toEqual([]);

    for (const filename of EXPECTED_ASSET_FILES) {
      const entry = parsed.files[filename];
      expect(isPlainObject(entry), `Invalid manifest entry for ${filename}`).toBe(true);
      if (!isPlainObject(entry)) continue;

      expect(Object.keys(entry).sort()).toEqual(['bytes', 'sha256']);
      expect(typeof entry.sha256).toBe('string');
      if (typeof entry.sha256 === 'string') {
        expect(SHA256_HEX_RE.test(entry.sha256)).toBe(true);
      }
      expect(typeof entry.bytes).toBe('number');
      if (typeof entry.bytes === 'number') {
        expect(Number.isInteger(entry.bytes)).toBe(true);
        expect(entry.bytes).toBeGreaterThan(0);
      }
    }
  });

  it('T3: satisfies offline SHA-256 integrity, binary/text sanity, and < 700 KB footprint budget', () => {
    expect(fs.existsSync(MANIFEST_PATH), `Missing manifest: ${MANIFEST_PATH}`).toBe(true);

    const parsed: unknown = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
    expect(isPlainObject(parsed)).toBe(true);
    if (!isPlainObject(parsed) || !isPlainObject(parsed.files)) return;

    let totalAssetBytes = 0;

    for (const filename of EXPECTED_ASSET_FILES) {
      const filePath = path.join(ASSET_DIR, filename);
      expect(fs.existsSync(filePath), `Missing vendored asset: ${filePath}`).toBe(true);

      const entry = parsed.files[filename];
      expect(isPlainObject(entry)).toBe(true);
      if (!isPlainObject(entry)) continue;

      const buf = fs.readFileSync(filePath);
      totalAssetBytes += buf.byteLength;

      expect(buf.byteLength).toBe(entry.bytes);
      expect(sha256Hex(buf)).toBe(entry.sha256);

      if (filename.endsWith('.wasm')) {
        expect(buf.byteLength).toBeGreaterThanOrEqual(WASM_V1_MAGIC.byteLength);
        expect(Array.from(buf.subarray(0, WASM_V1_MAGIC.byteLength))).toEqual(
          Array.from(WASM_V1_MAGIC),
        );
      } else if (filename.endsWith('.mjs')) {
        expect(buf.byteLength).toBeGreaterThan(1024);
        const text = buf.toString('utf8');
        expect(text).toContain('export');
      } else {
        const licenseText = buf.toString('utf8');
        expect(licenseText).toContain('MIT');
        expect(licenseText).toContain('Permission is hereby granted');
      }
    }

    expect(totalAssetBytes).toBeLessThan(MAX_TOTAL_BYTES);

    const allFiles = fs.readdirSync(ASSET_DIR);
    let totalDirBytes = 0;
    for (const name of allFiles) {
      totalDirBytes += fs.statSync(path.join(ASSET_DIR, name)).size;
    }
    expect(totalDirBytes).toBeLessThan(MAX_TOTAL_BYTES);
  });
});

describe('scripts/fetch-cubeopt-wasm.mjs --verify-only CLI', () => {
  it('T4: passes cleanly on real vendored assets from repo root and from an external cwd', () => {
    const fromRoot = runFetchScript(['--verify-only']);
    expect(fromRoot.exitCode).toBe(0);
    expect(fromRoot.stdout.trim().length).toBeGreaterThan(0);
    expect(fromRoot.stderr).toBe('');

    const fromTmp = runFetchScript(['--verify-only'], os.tmpdir());
    expect(fromTmp.exitCode).toBe(0);
    expect(fromTmp.stdout.trim().length).toBeGreaterThan(0);
    expect(fromTmp.stderr).toBe('');
  });

  it('T5: passes a valid synthetic fixture dir and fails closed on byte-corrupted or size-mismatched files', () => {
    const valid = createSyntheticFixtureDir();
    const validRes = runFetchScript(['--verify-only', '--dir', valid.dir]);
    expect(validRes.exitCode).toBe(0);
    expect(validRes.stdout.trim().length).toBeGreaterThan(0);
    expect(validRes.stderr).toBe('');

    // (a) Flip 1 byte in cube48opt1.wasm while preserving exact byte length
    const flipped = createSyntheticFixtureDir();
    const corruptedWasm = Buffer.from(flipped.buffers['cube48opt1.wasm']);
    const lastIdx = corruptedWasm.byteLength - 1;
    const origByte = corruptedWasm[lastIdx];
    expect(origByte).toBeDefined();
    if (origByte !== undefined) {
      corruptedWasm[lastIdx] = origByte ^ 0xff;
    }
    fs.writeFileSync(path.join(flipped.dir, 'cube48opt1.wasm'), corruptedWasm);

    const flippedRes = runFetchScript(['--verify-only', '--dir', flipped.dir]);
    expect(flippedRes.exitCode).toBe(1);
    expect(flippedRes.stderr.trim().length).toBeGreaterThan(0);
    expect(flippedRes.stderr).not.toContain('ERR_MODULE_NOT_FOUND');

    // (b) Append 1 byte to cube48opt3.mjs
    const appended = createSyntheticFixtureDir();
    const extendedMjs = Buffer.concat([
      appended.buffers['cube48opt3.mjs'],
      Buffer.from(' ', 'utf8'),
    ]);
    fs.writeFileSync(path.join(appended.dir, 'cube48opt3.mjs'), extendedMjs);

    const appendedRes = runFetchScript(['--verify-only', '--dir', appended.dir]);
    expect(appendedRes.exitCode).toBe(1);
    expect(appendedRes.stderr.trim().length).toBeGreaterThan(0);
    expect(appendedRes.stderr).not.toContain('ERR_MODULE_NOT_FOUND');
  });

  it('T6: fails closed on missing asset, missing manifest, malformed JSON manifest, or altered commit SHA', () => {
    // (a) Missing cube48opt3.wasm
    const missingAsset = createSyntheticFixtureDir();
    fs.unlinkSync(path.join(missingAsset.dir, 'cube48opt3.wasm'));
    const missingAssetRes = runFetchScript(['--verify-only', '--dir', missingAsset.dir]);
    expect(missingAssetRes.exitCode).toBe(1);
    expect(missingAssetRes.stderr.trim().length).toBeGreaterThan(0);
    expect(missingAssetRes.stderr).not.toContain('ERR_MODULE_NOT_FOUND');

    // (b) Missing SHA256SUMS.json
    const missingManifest = createSyntheticFixtureDir();
    fs.unlinkSync(path.join(missingManifest.dir, MANIFEST_FILENAME));
    const missingManifestRes = runFetchScript(['--verify-only', '--dir', missingManifest.dir]);
    expect(missingManifestRes.exitCode).toBe(1);
    expect(missingManifestRes.stderr.trim().length).toBeGreaterThan(0);
    expect(missingManifestRes.stderr).not.toContain('ERR_MODULE_NOT_FOUND');

    // (c) Malformed JSON in SHA256SUMS.json
    const malformedManifest = createSyntheticFixtureDir();
    fs.writeFileSync(
      path.join(malformedManifest.dir, MANIFEST_FILENAME),
      '{ "schemaVersion": 1, broken json',
      'utf8',
    );
    const malformedRes = runFetchScript(['--verify-only', '--dir', malformedManifest.dir]);
    expect(malformedRes.exitCode).toBe(1);
    expect(malformedRes.stderr.trim().length).toBeGreaterThan(0);
    expect(malformedRes.stderr).not.toContain('ERR_MODULE_NOT_FOUND');

    // (d) Altered commit SHA in SHA256SUMS.json
    const wrongCommit = createSyntheticFixtureDir();
    const badCommitManifest: Sha256Manifest = {
      ...wrongCommit.manifest,
      commit: '0'.repeat(40),
    };
    fs.writeFileSync(
      path.join(wrongCommit.dir, MANIFEST_FILENAME),
      `${JSON.stringify(badCommitManifest, null, 2)}\n`,
      'utf8',
    );
    const wrongCommitRes = runFetchScript(['--verify-only', '--dir', wrongCommit.dir]);
    expect(wrongCommitRes.exitCode).toBe(1);
    expect(wrongCommitRes.stderr.trim().length).toBeGreaterThan(0);
    expect(wrongCommitRes.stderr).not.toContain('ERR_MODULE_NOT_FOUND');
  });

  it('T7: rejects forbidden cube48opt2/cube48opt4 files, extra manifest entries, and >= 700 KB footprint', () => {
    // (a) Extra cube48opt2.wasm file on disk
    const extraOnDisk = createSyntheticFixtureDir();
    fs.writeFileSync(path.join(extraOnDisk.dir, 'cube48opt2.wasm'), WASM_V1_MAGIC);
    const extraDiskRes = runFetchScript(['--verify-only', '--dir', extraOnDisk.dir]);
    expect(extraDiskRes.exitCode).toBe(1);
    expect(extraDiskRes.stderr.trim().length).toBeGreaterThan(0);
    expect(extraDiskRes.stderr).not.toContain('ERR_MODULE_NOT_FOUND');

    // (b) Extra cube48opt4.wasm entry in SHA256SUMS.json
    const extraInManifest = createSyntheticFixtureDir();
    const manifestWithOpt4: Sha256Manifest = {
      ...extraInManifest.manifest,
      files: {
        ...extraInManifest.manifest.files,
        'cube48opt4.wasm': {
          sha256: sha256Hex(WASM_V1_MAGIC),
          bytes: WASM_V1_MAGIC.byteLength,
        },
      },
    };
    fs.writeFileSync(
      path.join(extraInManifest.dir, MANIFEST_FILENAME),
      `${JSON.stringify(manifestWithOpt4, null, 2)}\n`,
      'utf8',
    );
    const extraManifestRes = runFetchScript(['--verify-only', '--dir', extraInManifest.dir]);
    expect(extraManifestRes.exitCode).toBe(1);
    expect(extraManifestRes.stderr.trim().length).toBeGreaterThan(0);
    expect(extraManifestRes.stderr).not.toContain('ERR_MODULE_NOT_FOUND');

    // (c) Valid-hashed synthetic files totaling >= 716800 bytes
    const baseline = createSyntheticAssetBuffers();
    const otherFourBytes =
      baseline['cube48opt1.mjs'].byteLength +
      baseline['cube48opt1.wasm'].byteLength +
      baseline['cube48opt3.mjs'].byteLength +
      baseline.LICENSE.byteLength;
    const oversizedWasm = Buffer.alloc(MAX_TOTAL_BYTES - otherFourBytes, 0x00);
    WASM_V1_MAGIC.copy(oversizedWasm, 0);

    const oversized = createSyntheticFixtureDir({ 'cube48opt3.wasm': oversizedWasm });
    const oversizedRes = runFetchScript(['--verify-only', '--dir', oversized.dir]);
    expect(oversizedRes.exitCode).toBe(1);
    expect(oversizedRes.stderr.trim().length).toBeGreaterThan(0);
    expect(oversizedRes.stderr).not.toContain('ERR_MODULE_NOT_FOUND');
  });

  it('T8: exits with code 2 and stderr diagnostic on invalid CLI arguments', () => {
    const unknownFlag = runFetchScript(['--unknown-flag']);
    expect(unknownFlag.exitCode).toBe(2);
    expect(unknownFlag.stderr.trim().length).toBeGreaterThan(0);
    expect(unknownFlag.stderr).not.toContain('ERR_MODULE_NOT_FOUND');

    const missingDirValue = runFetchScript(['--dir']);
    expect(missingDirValue.exitCode).toBe(2);
    expect(missingDirValue.stderr.trim().length).toBeGreaterThan(0);
    expect(missingDirValue.stderr).not.toContain('ERR_MODULE_NOT_FOUND');

    const flagLikeDirValue = runFetchScript(['--dir', '--verify-only']);
    expect(flagLikeDirValue.exitCode).toBe(2);
    expect(flagLikeDirValue.stderr.trim().length).toBeGreaterThan(0);
    expect(flagLikeDirValue.stderr).not.toContain('ERR_MODULE_NOT_FOUND');
  });
});
