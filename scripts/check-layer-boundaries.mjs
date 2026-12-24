#!/usr/bin/env node
/**
 * Zero-dependency 4-layer DAG & anti-cheat boundary checker for Turn20.
 * Scans every .ts/.tsx file under <root>/src/ and enforces docs/IMPLEMENTATION_PLAN.md §2.2.
 *
 * Usage: node scripts/check-layer-boundaries.mjs [--root <dir>]
 * Exit codes: 0 = 0 violations, 1 = 1+ violations, 2 = usage error.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const JS_EXT_RE = /\.(?:[cm]?tsx?|[cm]?jsx?)$/;
const PURE_KOCIEMBA_FILES = new Set([
  'src/solvers/kociemba/coords',
  'src/solvers/kociemba/tables',
  'src/solvers/kociemba/search',
]);

/**
 * Single-pass lexer producing two newline-preserving views of JS/TS source:
 * - withoutComments: comments replaced with spaces (strings preserved for import extraction)
 * - withoutCommentsOrStrings: comments and string interiors replaced with spaces (for global checks)
 */
function stripCommentsAndStrings(source) {
  const n = source.length;
  const noComments = [];
  const noStrings = [];
  let i = 0;

  // Track nested template literal ${ ... } brace depth
  const templateBraceStack = [];

  const pushBoth = (ch) => {
    noComments.push(ch);
    noStrings.push(ch);
  };

  const pushSpaceKeepNewline = (ch, targetNoComments, targetNoStrings) => {
    const out = ch === '\n' ? '\n' : ' ';
    if (targetNoComments) noComments.push(out);
    if (targetNoStrings) noStrings.push(out);
  };

  while (i < n) {
    const ch = source[i];
    const next = i + 1 < n ? source[i + 1] : '';

    // Line comment //
    if (ch === '/' && next === '/') {
      while (i < n && source[i] !== '\n') {
        pushSpaceKeepNewline(source[i], true, true);
        i++;
      }
      continue;
    }

    // Block comment /* ... */
    if (ch === '/' && next === '*') {
      pushSpaceKeepNewline(ch, true, true);
      pushSpaceKeepNewline(next, true, true);
      i += 2;
      while (i < n) {
        if (source[i] === '*' && i + 1 < n && source[i + 1] === '/') {
          pushSpaceKeepNewline('*', true, true);
          pushSpaceKeepNewline('/', true, true);
          i += 2;
          break;
        }
        pushSpaceKeepNewline(source[i], true, true);
        i++;
      }
      continue;
    }

    // Single or double quoted string
    if (ch === "'" || ch === '"') {
      const quote = ch;
      pushBoth(quote);
      i++;
      while (i < n) {
        const c = source[i];
        if (c === '\\' && i + 1 < n) {
          noComments.push(c, source[i + 1]);
          pushSpaceKeepNewline(c, false, true);
          pushSpaceKeepNewline(source[i + 1], false, true);
          i += 2;
          continue;
        }
        if (c === quote) {
          pushBoth(quote);
          i++;
          break;
        }
        noComments.push(c);
        pushSpaceKeepNewline(c, false, true);
        i++;
      }
      continue;
    }

    // Template literal `...`
    if (ch === '`') {
      pushBoth('`');
      i++;
      i = consumeTemplateBody(source, i, noComments, noStrings, templateBraceStack);
      continue;
    }

    // Handle brace nesting inside template expressions ${ ... }
    if (templateBraceStack.length > 0) {
      if (ch === '{') {
        templateBraceStack[templateBraceStack.length - 1] += 1;
        pushBoth(ch);
        i++;
        continue;
      }
      if (ch === '}') {
        const depth = templateBraceStack[templateBraceStack.length - 1];
        if (depth === 0) {
          templateBraceStack.pop();
          pushBoth('}');
          i++;
          i = consumeTemplateBody(source, i, noComments, noStrings, templateBraceStack);
          continue;
        }
        templateBraceStack[templateBraceStack.length - 1] = depth - 1;
        pushBoth(ch);
        i++;
        continue;
      }
    }

    pushBoth(ch);
    i++;
  }

  return {
    withoutComments: noComments.join(''),
    withoutCommentsOrStrings: noStrings.join(''),
  };
}

function consumeTemplateBody(source, startIdx, noComments, noStrings, templateBraceStack) {
  const n = source.length;
  let i = startIdx;
  while (i < n) {
    const c = source[i];
    if (c === '\\' && i + 1 < n) {
      noComments.push(c, source[i + 1]);
      noStrings.push(c === '\n' ? '\n' : ' ', source[i + 1] === '\n' ? '\n' : ' ');
      i += 2;
      continue;
    }
    if (c === '`') {
      noComments.push('`');
      noStrings.push('`');
      return i + 1;
    }
    if (c === '$' && i + 1 < n && source[i + 1] === '{') {
      noComments.push('$', '{');
      noStrings.push('$', '{');
      templateBraceStack.push(0);
      return i + 2;
    }
    noComments.push(c);
    noStrings.push(c === '\n' ? '\n' : ' ');
    i++;
  }
  return i;
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

function extractModuleSpecifiers(codeWithoutComments) {
  const results = [];
  const patterns = [
    // import [type] ... from 'spec'
    /\bimport\s+(?:type\s+)?[A-Za-z0-9_$,*\s{}]+\bfrom\s*(['"])([^'"\n]+)\1/g,
    // export [type] (* [as ns] | { ... }) from 'spec'
    /\bexport\s+(?:type\s+)?(?:\*(?:\s+as\s+[A-Za-z0-9_$]+)?|\{[A-Za-z0-9_$,\s]*\})\s*from\s*(['"])([^'"\n]+)\1/g,
    // side-effect import 'spec'
    /\bimport\s*(['"])([^'"\n]+)\1/g,
    // dynamic import('spec')
    /(?<![.\w$])\bimport\s*\(\s*(['"])([^'"\n]+)\1\s*\)/g,
  ];

  const seen = new Set();
  for (const re of patterns) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(codeWithoutComments)) !== null) {
      const specifier = m[2];
      const line = lineNumberAt(codeWithoutComments, m.index);
      const key = `${line}:${specifier}`;
      if (!seen.has(key)) {
        seen.add(key);
        results.push({ specifier, line });
      }
    }
  }
  return results;
}

function listTsFiles(dir, rootDir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      listTsFiles(full, rootDir, out);
    } else if (entry.isFile() && /\.(?:ts|tsx)$/.test(entry.name)) {
      const rel = path.relative(rootDir, full).split(path.sep).join('/');
      out.push({ full, rel });
    }
  }
  return out;
}

function normalizeInternalTarget(relFile, specifier) {
  const dir = path.posix.dirname(relFile);
  const joined = path.posix.normalize(path.posix.join(dir, specifier));
  return joined.replace(JS_EXT_RE, '');
}

function isPkg(specifier, pkg) {
  return specifier === pkg || specifier.startsWith(`${pkg}/`);
}

function isCore(target) {
  return target === 'src/core' || target.startsWith('src/core/');
}

function isSolvers(target) {
  return target === 'src/solvers' || target.startsWith('src/solvers/');
}

function isSolversBarrel(target) {
  return target === 'src/solvers' || target === 'src/solvers/index';
}

function isSolversTypes(target) {
  return target === 'src/solvers/types';
}

function isPureKociemba(target) {
  return PURE_KOCIEMBA_FILES.has(target);
}

function isPlayback(target) {
  return target === 'src/playback' || target.startsWith('src/playback/');
}

function isScene(target) {
  return target === 'src/scene' || target.startsWith('src/scene/');
}

function isUi(target) {
  return target === 'src/ui' || target.startsWith('src/ui/');
}

function isRootEntry(target) {
  return target === 'src/App' || target === 'src/main';
}

function classifyZone(relFile) {
  if (relFile.startsWith('src/core/')) return 'core';
  if (
    relFile === 'src/solvers/kociemba/coords.ts' ||
    relFile === 'src/solvers/kociemba/tables.ts' ||
    relFile === 'src/solvers/kociemba/search.ts'
  ) {
    return 'kociemba-pure';
  }
  if (relFile === 'src/solvers/types.ts') return 'solvers-types';
  if (relFile.startsWith('src/solvers/')) return 'solvers-runtime';
  if (relFile.startsWith('src/playback/')) return 'playback';
  if (relFile.startsWith('src/scene/')) return 'scene';
  if (relFile.startsWith('src/ui/') || relFile === 'src/App.tsx' || relFile === 'src/main.tsx') {
    return 'ui';
  }
  return 'other';
}

const ZONE_FORBIDDEN_EXTERNALS = {
  core: ['react', 'react-dom', 'three', '@react-three/'],
  'kociemba-pure': ['react', 'react-dom', 'three', '@react-three/'],
  'solvers-types': ['react', 'react-dom', 'three', '@react-three/'],
  'solvers-runtime': ['react', 'react-dom', 'three', '@react-three/'],
  playback: ['react', 'react-dom', 'three', '@react-three/'],
  scene: [],
  ui: ['three', '@react-three/'],
  other: [],
};

const ZONE_FORBIDDEN_GLOBALS = {
  core: ['window', 'document', 'indexedDB', 'Worker', 'self.postMessage'],
  'kociemba-pure': ['window', 'document', 'indexedDB', 'Worker', 'self.postMessage'],
  'solvers-types': ['window', 'document'],
  'solvers-runtime': ['document'],
  playback: ['window', 'document', 'Worker', 'indexedDB'],
  scene: [],
  ui: [],
  other: [],
};

function isExternalForbidden(specifier, forbiddenList) {
  for (const rule of forbiddenList) {
    if (rule.endsWith('/')) {
      if (specifier.startsWith(rule)) return rule;
    } else if (isPkg(specifier, rule)) {
      return rule;
    }
  }
  return null;
}

function isInternalAllowed(zone, target, rawSpecifier) {
  switch (zone) {
    case 'core':
      return isCore(target);
    case 'kociemba-pure':
      return isCore(target) || isSolversTypes(target) || isPureKociemba(target);
    case 'solvers-types':
      return isCore(target) || isSolversTypes(target);
    case 'solvers-runtime':
      return isCore(target) || isSolvers(target);
    case 'playback':
      return isCore(target) || isPlayback(target) || isSolversTypes(target);
    case 'scene':
      return isCore(target) || isPlayback(target) || isScene(target);
    case 'ui':
      return (
        isCore(target) ||
        isSolversBarrel(target) ||
        isSolversTypes(target) ||
        isPlayback(target) ||
        isScene(target) ||
        isUi(target) ||
        isRootEntry(target) ||
        rawSpecifier.endsWith('.css')
      );
    default:
      return true;
  }
}

function checkForbiddenGlobals(relFile, zone, codeWithoutCommentsOrStrings, violations) {
  const forbidden = ZONE_FORBIDDEN_GLOBALS[zone] ?? [];
  for (const globalName of forbidden) {
    const re =
      globalName === 'self.postMessage'
        ? /(?:^|[^.\w$])self\s*\.\s*postMessage\b/g
        : new RegExp(
            `(?:^|[^.\\w$])(?:globalThis\\s*\\.\\s*)?(${globalName})\\b(?!\\s*:)`,
            'g',
          );
    let m;
    while ((m = re.exec(codeWithoutCommentsOrStrings)) !== null) {
      const line = lineNumberAt(codeWithoutCommentsOrStrings, m.index);
      violations.push({
        file: relFile,
        line,
        rule: `forbidden-global:${zone}`,
        message: `${zone} module must not reference browser/worker global "${globalName}"`,
      });
    }
  }
}

function checkAntiCheatSolverRules(relFile, codeWithoutCommentsOrStrings, violations) {
  if (!relFile.startsWith('src/solvers/')) return;
  const antiCheatRe = /(?<![.\w$])\b(scrambleMoves|moveHistory)\b/g;
  let m;
  while ((m = antiCheatRe.exec(codeWithoutCommentsOrStrings)) !== null) {
    const line = lineNumberAt(codeWithoutCommentsOrStrings, m.index);
    violations.push({
      file: relFile,
      line,
      rule: 'anti-cheat:solver-history-forbidden',
      message: `src/solvers/** must never reference "${m[1]}" (FaceletString-only anti-cheat boundary)`,
    });
  }
}

export function checkLayerBoundaries(rootDir = process.cwd()) {
  const resolvedRoot = path.resolve(rootDir);
  const srcDir = path.join(resolvedRoot, 'src');
  const files = listTsFiles(srcDir, resolvedRoot).sort((a, b) => a.rel.localeCompare(b.rel));
  const violations = [];

  for (const { full, rel } of files) {
    const source = fs.readFileSync(full, 'utf8');
    const zone = classifyZone(rel);
    const { withoutComments, withoutCommentsOrStrings } = stripCommentsAndStrings(source);

    const specifiers = extractModuleSpecifiers(withoutComments);
    const forbiddenExternals = ZONE_FORBIDDEN_EXTERNALS[zone] ?? [];

    for (const { specifier, line } of specifiers) {
      if (specifier.startsWith('.')) {
        const target = normalizeInternalTarget(rel, specifier);
        if (rel.startsWith('src/solvers/') && isPlayback(target)) {
          violations.push({
            file: rel,
            line,
            rule: 'anti-cheat:solver-playback-import',
            message: `src/solvers/** must never import src/playback/** ("${specifier}" -> "${target}")`,
          });
          continue;
        }
        if (zone === 'ui' && isSolvers(target) && !isSolversBarrel(target) && !isSolversTypes(target)) {
          violations.push({
            file: rel,
            line,
            rule: 'forbidden-deep-solver-import:ui',
            message: `UI/root module must import solvers via src/solvers barrel or src/solvers/types.ts, not "${specifier}" ("${target}")`,
          });
          continue;
        }
        if (!isInternalAllowed(zone, target, specifier)) {
          violations.push({
            file: rel,
            line,
            rule: `forbidden-internal-import:${zone}`,
            message: `${zone} module cannot import "${specifier}" (resolves to "${target}")`,
          });
        }
      } else {
        const matched = isExternalForbidden(specifier, forbiddenExternals);
        if (matched !== null) {
          violations.push({
            file: rel,
            line,
            rule: `forbidden-external-import:${zone}`,
            message: `${zone} module cannot import external package "${specifier}" (forbidden: ${matched})`,
          });
        }
      }
    }

    checkForbiddenGlobals(rel, zone, withoutCommentsOrStrings, violations);
    checkAntiCheatSolverRules(rel, withoutCommentsOrStrings, violations);
  }

  return { filesChecked: files.length, violations };
}

function parseCliArgs(argv) {
  let rootDir = process.cwd();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--root') {
      const next = argv[++i];
      if (!next) {
        throw new Error('Missing value for --root');
      }
      rootDir = next;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { rootDir };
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
    const { rootDir } = parseCliArgs(process.argv.slice(2));
    const { filesChecked, violations } = checkLayerBoundaries(rootDir);
    if (violations.length > 0) {
      for (const v of violations) {
        console.error(`${v.file}:${v.line}: [${v.rule}] ${v.message}`);
      }
      console.error(
        `[check:layers] FAILED with ${violations.length} violation(s) across ${filesChecked} file(s).`,
      );
      process.exitCode = 1;
    } else {
      console.log(
        `[check:layers] Passed (0 violations across ${filesChecked} file(s)).`,
      );
      process.exitCode = 0;
    }
  } catch (err) {
    console.error(`[check:layers] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 2;
  }
}
