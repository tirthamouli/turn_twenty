import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const SCRIPT_PATH = path.join(REPO_ROOT, 'scripts', 'check-layer-boundaries.mjs');

interface CheckerRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

const tempDirs: string[] = [];

function createFixtureRepo(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'turn20-layers-'));
  tempDirs.push(dir);
  for (const [relPath, content] of Object.entries(files)) {
    const fullPath = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, 'utf8');
  }
  return dir;
}

function runLayerCheck(rootDir: string): CheckerRunResult {
  try {
    const stdout = execFileSync(process.execPath, [SCRIPT_PATH, '--root', rootDir], {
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
      const execErr = err as { status: number | null; stdout: string | Buffer; stderr: string | Buffer };
      return {
        exitCode: execErr.status ?? 1,
        stdout: String(execErr.stdout),
        stderr: String(execErr.stderr),
      };
    }
    throw err;
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('scripts/check-layer-boundaries.mjs', () => {
  it('passes valid 4-layer DAG imports and ignores comments and string literals', () => {
    const root = createFixtureRepo({
      'src/core/types.ts': `export type FaceletString = string;\n`,
      'src/core/cube.ts': `
        // Comments mentioning window, document, Worker, or three must not trigger errors
        /* import 'three'; import '../playback/controller'; */
        import type { FaceletString } from './types';
        export const MSG = 'window document Worker indexedDB self.postMessage';
        export function identity(s: FaceletString): FaceletString { return s; }
      `,
      'src/solvers/types.ts': `import type { FaceletString } from '../core/types';\nexport type SolveInput = FaceletString;\n`,
      'src/solvers/kociemba/coords.ts': `import type { FaceletString } from '../../core/types';\nimport type { SolveInput } from '../types';\nexport const fn = (x: FaceletString): SolveInput => x;\n`,
      'src/solvers/kociemba/search.ts': `import { fn } from './coords';\nexport const solve = (facelets: string) => fn(facelets);\n`,
      'src/solvers/index.ts': `export type { SolveInput } from './types';\nexport { solve } from './kociemba/search';\n`,
      'src/playback/controller.ts': `import { identity } from '../core/cube';\nimport type { SolveInput } from '../solvers/types';\nexport const run = (s: SolveInput) => identity(s);\n`,
      'src/scene/CubeViewport.tsx': `import * as THREE from 'three';\nimport { identity } from '../core/cube';\nimport { run } from '../playback/controller';\nexport const viewport = () => ({ THREE, identity, run });\n`,
      'src/ui/ControlDock.tsx': `import { solve } from '../solvers';\nimport type { SolveInput } from '../solvers/types';\nimport { run } from '../playback/controller';\nimport { viewport } from '../scene/CubeViewport';\nexport const Dock = (s: SolveInput) => ({ s: solve(s), r: run(s), v: viewport() });\n`,
      'src/App.tsx': `import { Dock } from './ui/ControlDock';\nimport { solve } from './solvers/index';\nexport const App = () => ({ Dock, solve });\n`,
      'src/main.tsx': `import { App } from './App';\nimport './index.css';\nexport const mount = () => App();\n`,
    });

    const result = runLayerCheck(root);
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
  });

  it('rejects src/core importing three, react, window, or src/playback', () => {
    const root = createFixtureRepo({
      'src/core/bad-three.ts': `import * as THREE from 'three';\nexport const v = new THREE.Vector3();\n`,
      'src/core/bad-react.ts': `import { useState } from 'react';\nexport const h = useState;\n`,
      'src/core/bad-window.ts': `export const read = () => window.localStorage.getItem('k');\n`,
      'src/core/bad-playback.ts': `import { ctrl } from '../playback/controller';\nexport const x = ctrl;\n`,
    });

    const result = runLayerCheck(root);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('src/core/bad-three.ts:');
    expect(result.stderr).toContain('src/core/bad-react.ts:');
    expect(result.stderr).toContain('src/core/bad-window.ts:');
    expect(result.stderr).toContain('src/core/bad-playback.ts:');
  });

  it('rejects pure kociemba modules referencing Worker, window, or src/solvers/optimal', () => {
    const root = createFixtureRepo({
      'src/solvers/kociemba/search.ts': `
        import { opt } from '../optimal/adapter';
        export const start = () => {
          const w = new Worker('x');
          return { opt, w, loc: window.location.href };
        };
      `,
    });

    const result = runLayerCheck(root);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('forbidden-internal-import:kociemba-pure');
    expect(result.stderr).toContain('forbidden-global:kociemba-pure');
    expect(result.stderr).toContain('"Worker"');
    expect(result.stderr).toContain('"window"');
  });

  it('rejects anti-cheat violations in src/solvers (playback import or scrambleMoves/moveHistory)', () => {
    const root = createFixtureRepo({
      'src/solvers/optimal/adapter.ts': `
        import { controller } from '../../playback/controller';
        export function solve(facelets: string, scrambleMoves: string[], moveHistory: string[]) {
          return { facelets, scrambleMoves, moveHistory, controller };
        }
      `,
    });

    const result = runLayerCheck(root);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('anti-cheat:solver-playback-import');
    expect(result.stderr).toContain('anti-cheat:solver-history-forbidden');
    expect(result.stderr).toContain('scrambleMoves');
    expect(result.stderr).toContain('moveHistory');
  });

  it('rejects src/scene importing src/ui or src/solvers', () => {
    const root = createFixtureRepo({
      'src/scene/BadScene.tsx': `
        import { Dock } from '../ui/ControlDock';
        import { solve } from '../solvers';
        export const Bad = () => ({ Dock, solve });
      `,
    });

    const result = runLayerCheck(root);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('forbidden-internal-import:scene');
    expect(result.stderr).toContain('../ui/ControlDock');
    expect(result.stderr).toContain('../solvers');
  });

  it('rejects src/ui, src/App.tsx, and src/main.tsx importing deep src/solvers/*/* or three/@react-three', () => {
    const root = createFixtureRepo({
      'src/ui/BadPanel.tsx': `
        import { search } from '../solvers/kociemba/search';
        import * as THREE from 'three';
        export const BadPanel = () => ({ search, THREE });
      `,
      'src/App.tsx': `
        import { Canvas } from '@react-three/fiber';
        import { opt } from './solvers/optimal/adapter';
        export const App = () => ({ Canvas, opt });
      `,
      'src/main.tsx': `
        import { tables } from './solvers/kociemba/tables';
        export const boot = () => tables;
      `,
    });

    const result = runLayerCheck(root);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('src/ui/BadPanel.tsx:');
    expect(result.stderr).toContain('forbidden-deep-solver-import:ui');
    expect(result.stderr).toContain('forbidden-external-import:ui');
    expect(result.stderr).toContain('src/App.tsx:');
    expect(result.stderr).toContain('@react-three/fiber');
    expect(result.stderr).toContain('src/main.tsx:');
  });
});

describe('C02 repo-local skills and orchestrator config governance', () => {
  const EXPECTED_SKILLS = [
    'turn20-cube-core',
    'turn20-solvers-workers',
    'turn20-r3f-cube-playback',
    'turn20-studio-ui-verification',
  ] as const;

  it('validates all 4 .agents/skills/turn20-*/SKILL.md frontmatter and body line caps', () => {
    for (const folderName of EXPECTED_SKILLS) {
      const skillPath = path.join(REPO_ROOT, '.agents', 'skills', folderName, 'SKILL.md');
      expect(fs.existsSync(skillPath), `Missing skill file: ${skillPath}`).toBe(true);

      const raw = fs.readFileSync(skillPath, 'utf8').replace(/\r\n/g, '\n');
      const fmMatch = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
      expect(fmMatch, `Invalid YAML frontmatter in ${folderName}/SKILL.md`).not.toBeNull();
      if (fmMatch === null) continue;

      const frontmatter = fmMatch[1] ?? '';
      const body = fmMatch[2] ?? '';

      const nameMatch = /^name:\s*["']?([^"'\n]+)["']?\s*$/m.exec(frontmatter);
      expect(nameMatch?.[1]?.trim()).toBe(folderName);

      const descMatch = /^description:\s*["']?([\s\S]*?)["']?\s*$/m.exec(frontmatter);
      const description = descMatch?.[1]?.trim() ?? '';
      expect(description.length).toBeGreaterThan(0);
      expect(description.length).toBeLessThanOrEqual(220);

      const bodyLines = body.trimEnd().split('\n').length;
      expect(bodyLines).toBeLessThanOrEqual(150);
    }
  });

  it('validates orchestrator.config.json parses cleanly with all required top-level fields', () => {
    const configPath = path.join(REPO_ROOT, 'orchestrator.config.json');
    expect(fs.existsSync(configPath)).toBe(true);

    const parsed: unknown = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    expect(typeof parsed).toBe('object');
    expect(parsed).not.toBeNull();

    const cfg = parsed as Record<string, unknown>;
    expect(cfg.version).toBe(1);
    expect(cfg.project).toBe('turn_twenty');
    expect(cfg.trailer_prefix).toBe('Turn20');
    expect(typeof cfg.commands).toBe('object');
    expect(Array.isArray(cfg.check_scripts)).toBe(true);
    expect(Array.isArray(cfg.confirm_paths)).toBe(true);
  });
});
