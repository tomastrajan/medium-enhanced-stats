import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildFirefox,
  transformManifest,
} from '../scripts/build-firefox.mjs';
import { buildSafariStaging } from '../scripts/build-safari.mjs';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const rootManifest = JSON.parse(
  readFileSync(path.join(repoRoot, 'manifest.json'), 'utf8')
);

const tempDirs = [];

after(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeFixture({ dashboard = true } = {}) {
  const rootDir = mkdtempSync(path.join(os.tmpdir(), 'mes-build-'));
  tempDirs.push(rootDir);

  writeFileSync(
    path.join(rootDir, 'manifest.json'),
    `${JSON.stringify(rootManifest, null, 2)}\n`
  );
  mkdirSync(path.join(rootDir, 'src', 'nested'), { recursive: true });
  writeFileSync(path.join(rootDir, 'src', 'background.js'), '// background\n');
  writeFileSync(path.join(rootDir, 'src', 'nested', 'module.js'), '// nested\n');
  writeFileSync(path.join(rootDir, 'README.md'), '# readme\n');
  mkdirSync(path.join(rootDir, 'dashboard', 'build', 'assets'), {
    recursive: true,
  });
  mkdirSync(path.join(rootDir, 'dashboard', 'src'), { recursive: true });
  writeFileSync(path.join(rootDir, 'dashboard', 'src', 'app.svelte'), '// src\n');
  if (dashboard) {
    writeFileSync(
      path.join(rootDir, 'dashboard', 'build', 'index.html'),
      '<html></html>'
    );
    writeFileSync(
      path.join(rootDir, 'dashboard', 'build', 'assets', 'app.js'),
      '// app\n'
    );
  }
  return rootDir;
}

test('root manifest is cross-browser: service worker + scripts + module type', () => {
  assert.equal(rootManifest.background.service_worker, 'src/background.js');
  assert.deepEqual(rootManifest.background.scripts, ['src/background.js']);
  assert.equal(rootManifest.background.type, 'module');
  assert.equal(rootManifest.browser_specific_settings, undefined);
});

test('transformManifest produces a Firefox manifest and does not mutate input', () => {
  const snapshot = structuredClone(rootManifest);
  const firefox = transformManifest(rootManifest);

  assert.equal('service_worker' in firefox.background, false);
  assert.deepEqual(firefox.background.scripts, ['src/background.js']);
  assert.equal(firefox.background.type, 'module');

  const gecko = firefox.browser_specific_settings.gecko;
  assert.equal(gecko.id, 'medium-enhanced-stats@tomastrajan.github.io');
  assert.ok(Number(gecko.strict_min_version) >= 127);
  assert.deepEqual(gecko.data_collection_permissions, { required: ['none'] });

  assert.deepEqual(firefox.permissions, rootManifest.permissions);
  assert.deepEqual(firefox.host_permissions, rootManifest.host_permissions);
  assert.deepEqual(firefox.content_scripts, rootManifest.content_scripts);
  assert.deepEqual(firefox.action, rootManifest.action);
  assert.deepEqual(firefox.icons, rootManifest.icons);
  assert.equal(firefox.manifest_version, rootManifest.manifest_version);
  assert.equal(firefox.name, rootManifest.name);

  assert.deepEqual(rootManifest, snapshot);
  assert.notEqual(firefox, rootManifest);
  assert.notEqual(firefox.background, rootManifest.background);
});

test('transformManifest preserves existing browser_specific_settings fields', () => {
  const manifest = {
    ...structuredClone(rootManifest),
    browser_specific_settings: {
      gecko_android: { strict_min_version: '128.0' },
      gecko: { strict_max_version: '150.*' },
    },
  };
  const firefox = transformManifest(manifest);
  assert.deepEqual(
    firefox.browser_specific_settings.gecko_android,
    { strict_min_version: '128.0' }
  );
  assert.equal(firefox.browser_specific_settings.gecko.strict_max_version, '150.*');
  assert.equal(
    firefox.browser_specific_settings.gecko.id,
    'medium-enhanced-stats@tomastrajan.github.io'
  );
});

test('buildFirefox writes a cleaned Firefox build', () => {
  const rootDir = makeFixture();
  const { outDir } = buildFirefox({ rootDir });
  assert.equal(outDir, path.join(rootDir, 'dist', 'firefox'));

  const manifestText = readFileSync(path.join(outDir, 'manifest.json'), 'utf8');
  assert.ok(manifestText.endsWith('\n'));
  const manifest = JSON.parse(manifestText);
  assert.deepEqual(manifest, transformManifest(rootManifest));
  assert.equal('service_worker' in manifest.background, false);
  assert.equal(
    manifestText,
    `${JSON.stringify(manifest, null, 2)}\n`
  );

  assert.equal(
    readFileSync(path.join(outDir, 'src', 'background.js'), 'utf8'),
    '// background\n'
  );
  assert.equal(
    readFileSync(path.join(outDir, 'src', 'nested', 'module.js'), 'utf8'),
    '// nested\n'
  );
  assert.equal(
    readFileSync(path.join(outDir, 'dashboard', 'build', 'index.html'), 'utf8'),
    '<html></html>'
  );
  assert.equal(
    readFileSync(
      path.join(outDir, 'dashboard', 'build', 'assets', 'app.js'),
      'utf8'
    ),
    '// app\n'
  );
  assert.equal(existsSync(path.join(outDir, 'dashboard', 'src')), false);
  assert.equal(existsSync(path.join(outDir, 'README.md')), false);
  assert.equal(existsSync(path.join(outDir, 'node_modules')), false);
});

test('buildFirefox cleans a previous output and supports a custom outDir', () => {
  const rootDir = makeFixture();
  const outDir = path.join(rootDir, 'custom-out');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, 'stale.txt'), 'stale');

  const result = buildFirefox({ rootDir, outDir });
  assert.equal(result.outDir, outDir);
  assert.equal(existsSync(path.join(outDir, 'stale.txt')), false);
  assert.equal(existsSync(path.join(outDir, 'manifest.json')), true);
});

test('buildFirefox fails clearly when dashboard/build is missing', () => {
  const rootDir = makeFixture({ dashboard: false });
  assert.throws(() => buildFirefox({ rootDir }), /pnpm build:dashboard/);
  assert.equal(existsSync(path.join(rootDir, 'dist', 'firefox')), false);
});

test('buildSafariStaging copies root manifest and runtime files only', () => {
  const rootDir = makeFixture();
  const { outDir } = buildSafariStaging({ rootDir });
  assert.equal(outDir, path.join(rootDir, 'dist', 'safari-extension'));

  const manifestText = readFileSync(path.join(outDir, 'manifest.json'), 'utf8');
  assert.equal(
    manifestText,
    readFileSync(path.join(rootDir, 'manifest.json'), 'utf8')
  );
  const manifest = JSON.parse(manifestText);
  assert.equal(manifest.background.service_worker, 'src/background.js');
  assert.equal(manifest.browser_specific_settings, undefined);

  assert.equal(
    readFileSync(path.join(outDir, 'src', 'background.js'), 'utf8'),
    '// background\n'
  );
  assert.equal(
    readFileSync(path.join(outDir, 'src', 'nested', 'module.js'), 'utf8'),
    '// nested\n'
  );
  assert.equal(
    readFileSync(path.join(outDir, 'dashboard', 'build', 'index.html'), 'utf8'),
    '<html></html>'
  );
  assert.equal(
    readFileSync(
      path.join(outDir, 'dashboard', 'build', 'assets', 'app.js'),
      'utf8'
    ),
    '// app\n'
  );
  assert.equal(existsSync(path.join(outDir, 'dashboard', 'src')), false);
  assert.equal(existsSync(path.join(outDir, 'README.md')), false);
  assert.equal(existsSync(path.join(outDir, 'node_modules')), false);
});

test('buildSafariStaging cleans a previous staging folder and fails without dashboard build', () => {
  const rootDir = makeFixture();
  const outDir = path.join(rootDir, 'staging');
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, 'stale.txt'), 'stale');
  buildSafariStaging({ rootDir, outDir });
  assert.equal(existsSync(path.join(outDir, 'stale.txt')), false);

  const missingRoot = makeFixture({ dashboard: false });
  assert.throws(
    () => buildSafariStaging({ rootDir: missingRoot }),
    /pnpm build:dashboard/
  );
  assert.equal(
    existsSync(path.join(missingRoot, 'dist', 'safari-extension')),
    false
  );
});
