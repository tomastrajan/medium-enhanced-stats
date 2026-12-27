import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT_ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);

const GECKO_ID = 'medium-enhanced-stats@tomastrajan.github.io';

export function transformManifest(manifest) {
  const firefoxManifest = structuredClone(manifest);
  const background = { ...(firefoxManifest.background || {}) };
  background.scripts = ['src/background.js'];
  delete background.service_worker;
  firefoxManifest.background = background;

  const settings = { ...(firefoxManifest.browser_specific_settings || {}) };
  firefoxManifest.browser_specific_settings = {
    ...settings,
    gecko: {
      ...(settings.gecko || {}),
      id: GECKO_ID,
      strict_min_version: '142.0',
      data_collection_permissions: { required: ['none'] },
    },
  };

  return firefoxManifest;
}

export function buildFirefox({
  rootDir = DEFAULT_ROOT_DIR,
  outDir = path.join(rootDir, 'dist', 'firefox'),
} = {}) {
  const dashboardBuildDir = path.join(rootDir, 'dashboard', 'build');
  if (!existsSync(path.join(dashboardBuildDir, 'index.html'))) {
    throw new Error(
      `Dashboard build not found at ${path.join(dashboardBuildDir, 'index.html')}. Run pnpm build:dashboard first.`
    );
  }

  const manifestPath = path.join(rootDir, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`Manifest not found at ${manifestPath}.`);
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const firefoxManifest = transformManifest(manifest);

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  writeFileSync(
    path.join(outDir, 'manifest.json'),
    `${JSON.stringify(firefoxManifest, null, 2)}\n`
  );

  const skipJunk = (source) => path.basename(source) !== '.DS_Store';
  cpSync(path.join(rootDir, 'src'), path.join(outDir, 'src'), {
    recursive: true,
    filter: skipJunk,
  });
  cpSync(dashboardBuildDir, path.join(outDir, 'dashboard', 'build'), {
    recursive: true,
    filter: skipJunk,
  });

  return { outDir };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const outArg = process.argv[2];
    const outDir = outArg
      ? path.resolve(process.cwd(), outArg)
      : path.join(DEFAULT_ROOT_DIR, 'dist', 'firefox');
    const result = buildFirefox({ outDir });
    console.log(`Firefox build written to ${result.outDir}`);
  } catch (error) {
    console.error(error && error.message ? error.message : error);
    process.exitCode = 1;
  }
}
