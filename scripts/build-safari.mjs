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

const BUNDLE_IDENTIFIER = 'com.tomastrajan.Medium-Enhanced-Stats';

export function buildSafariStaging({
  rootDir = DEFAULT_ROOT_DIR,
  outDir = path.join(rootDir, 'dist', 'safari-extension'),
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

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  writeFileSync(
    path.join(outDir, 'manifest.json'),
    readFileSync(manifestPath, 'utf8')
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
      : path.join(DEFAULT_ROOT_DIR, 'dist', 'safari-extension');
    const result = buildSafariStaging({ outDir });
    console.log(`Safari extension staging written to ${result.outDir}`);
    console.log('Convert it into an Xcode project with:');
    console.log(
      `  xcrun safari-web-extension-converter --macos-only --copy-resources --app-name "Medium Enhanced Stats" --bundle-identifier ${BUNDLE_IDENTIFIER} --project-location safari ${result.outDir}`
    );
  } catch (error) {
    console.error(error && error.message ? error.message : error);
    process.exitCode = 1;
  }
}
