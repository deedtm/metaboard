#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';

const target = process.argv[2];
if (!target) {
  console.error('Usage: npm run validate-game <directory-or-bundle.mjs>');
  process.exit(1);
}

const resolved = path.resolve(target);
if (!fs.existsSync(resolved)) {
  console.error(`Path not found: ${resolved}`);
  process.exit(1);
}

const FALLBACK_FORBIDDEN_PATTERNS = [
  { code: 'NET_FETCH', re: /\bfetch\s*\(/, desc: 'Network access via fetch()' },
  { code: 'NET_WS', re: /\bWebSocket\b/, desc: 'Network access via WebSocket' },
  { code: 'NET_XHR', re: /\bXMLHttpRequest\b/, desc: 'Network access via XMLHttpRequest' },
  { code: 'CODE_EVAL', re: /\beval\s*\(/, desc: 'Dynamic code execution via eval()' },
  { code: 'CODE_FUNCTION', re: /\bnew\s+Function\b/, desc: 'Dynamic code execution via new Function()' },
  { code: 'DOM_COOKIE', re: /document\.cookie\b/, desc: 'Reading/writing cookies' },
  { code: 'STORAGE_LOCAL', re: /\blocalStorage\b/, desc: 'Accessing localStorage' },
  { code: 'STORAGE_SESSION', re: /\bsessionStorage\b/, desc: 'Accessing sessionStorage' },
  { code: 'NAV_OPEN', re: /window\.open\s*\(/, desc: 'Opening popups/redirects' },
  { code: 'NAV_LOCATION', re: /\b(?:window\.)?location\.(?:href|assign|replace)\b/, desc: 'Mutating page location' },
  { code: 'NODE_FS', re: /['"](?:node:)?fs['"]/, desc: 'Node filesystem access' },
  { code: 'NODE_CP', re: /['"](?:node:)?child_process['"]/, desc: 'Spawning processes' },
  { code: 'PROCESS_ENV', re: /\bprocess\.env\b/, desc: 'Reading environment variables' },
  { code: 'DYNAMIC_IMPORT', re: /\bimport\s*\(/, desc: 'Dynamic import()' }
];

const errors = [];
const warnings = [];

const coreDist = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '../packages/core/dist/index.js'
);
let coreSdk = null;
if (fs.existsSync(coreDist)) {
  coreSdk = await import(pathToFileURL(coreDist).href);
}

function scanFileSecurity(filePath) {
  const text = fs.readFileSync(filePath, 'utf8');
  if (coreSdk?.scanBundleSecurity) {
    for (const issue of coreSdk.scanBundleSecurity(text)) {
      errors.push(`[SECURITY:${issue.code}] ${path.basename(filePath)}:${issue.line} — ${issue.desc}`);
    }
    return;
  }
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*\/\//.test(line)) continue;
    for (const rule of FALLBACK_FORBIDDEN_PATTERNS) {
      if (rule.re.test(line)) {
        errors.push(`[SECURITY:${rule.code}] ${path.basename(filePath)}:${i + 1} — ${rule.desc}`);
      }
    }
  }
}

const stat = fs.statSync(resolved);
if (stat.isDirectory()) {
  const manifestPath = path.join(resolved, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    errors.push('[MANIFEST] Missing manifest.json');
  } else {
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      if (!manifest.id || !/^[a-z0-9][a-z0-9._-]{1,48}$/.test(manifest.id)) {
        errors.push('[MANIFEST] Invalid or missing "id"');
      }
      if (!manifest.version || typeof manifest.version !== 'string') {
        errors.push('[MANIFEST] Missing "version"');
      }
      if (!manifest.author?.name || typeof manifest.author.name !== 'string') {
        errors.push('[MANIFEST] Missing "author.name"');
      }
    } catch (e) {
      errors.push(`[MANIFEST] Invalid JSON: ${String(e)}`);
    }
  }

  for (const name of fs.readdirSync(resolved)) {
    if (name.endsWith('.test.ts') || name.endsWith('.test.js')) continue;
    if (/\.(?:ts|tsx|js|jsx|mjs|cjs)$/.test(name)) {
      scanFileSecurity(path.join(resolved, name));
    }
  }

  const bundlePath = ['bundle.mjs', 'dist/index.mjs', 'index.mjs'].find((rel) =>
    fs.existsSync(path.join(resolved, rel))
  );
  if (bundlePath) {
    await runRuntimeValidation(path.join(resolved, bundlePath));
  } else {
    warnings.push('[RUNTIME] No compiled bundle.mjs found — static security & manifest checks only.');
  }
} else {
  scanFileSecurity(resolved);
  const bytes = fs.readFileSync(resolved);
  const hash = crypto.createHash('sha256').update(bytes).digest('hex');
  console.log(`SHA-256: ${hash}`);
  if (/\.(?:mjs|js)$/.test(resolved)) {
    await runRuntimeValidation(resolved);
  }
}

async function runRuntimeValidation(bundleFile) {
  if (!coreSdk?.validateGameModule) {
    warnings.push('[RUNTIME] @metaboard/core dist not built — run `npm run build:packages` first.');
    return;
  }
  const loaded = await import(pathToFileURL(bundleFile).href);
  const bundle = loaded.default ?? loaded.gameBundle;
  if (!bundle || !bundle.module || !bundle.ui) {
    errors.push('[RUNTIME] Bundle must export default { module, ui }');
    return;
  }
  const report = coreSdk.validateGameModule(bundle.module);
  for (const issue of report.errors) {
    errors.push(`[CONTRACT:${issue.code}] ${issue.message}`);
  }
  for (const issue of report.warnings) {
    warnings.push(`[WARN:${issue.code}] ${issue.message}`);
  }

  if (bundle.interactions !== undefined) {
    if (!Array.isArray(bundle.interactions)) {
      errors.push('[CONTRACT:IX_NOT_ARRAY] bundle.interactions must be an array');
    } else if (bundle.interactions.length > 0 && coreSdk.validateInteractionModule) {
      let ixPassed = 0;
      for (const ix of bundle.interactions) {
        const ixReport = coreSdk.validateInteractionModule(ix);
        if (ixReport.ok) ixPassed += 1;
        for (const issue of ixReport.errors) {
          errors.push(`[CONTRACT:${issue.code}] ${issue.message}`);
        }
        for (const issue of ixReport.warnings) {
          warnings.push(`[WARN:${issue.code}] ${issue.message}`);
        }
      }
      console.log(`Chaos interactions validated: ${ixPassed}/${bundle.interactions.length}`);
    }
  }
}

for (const w of warnings) console.warn(w);
if (errors.length > 0) {
  for (const e of errors) console.error(e);
  console.error(`\nFAIL (${errors.length} error(s), ${warnings.length} warning(s))`);
  process.exit(1);
}
console.log(`\nPASS (0 errors, ${warnings.length} warning(s))`);
