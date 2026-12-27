import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * @param {string} html
 * @returns {{ html: string, bootstrapScript: string }}
 */
export function transformFallbackHtml(html) {
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  if (!scriptMatch) {
    throw new Error('No inline bootstrap script found');
  }

  const bootstrapScript = scriptMatch[1]
    .replace(/(^|[;{]\s*|\n\s*)(__sveltekit_[A-Za-z0-9_]+)\s*=/g, '$1var $2 =')
    .replace(/document\.currentScript\.parentElement/g, "document.getElementById('app')")
    .replace(/(["'])\/_app\//g, '$1./_app/');

  const transformed = html
    .replace(scriptMatch[0], '<script type="module" src="./bootstrap.js"></script>')
    .replace(/(href|src)="\/(?!\/)/g, '$1="./');

  if (/<script(?![^>]*\bsrc=)[^>]*>/i.test(transformed)) {
    throw new Error('Inline script remained after transform');
  }

  return { html: transformed, bootstrapScript };
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const buildDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'build');
  const fallbackPath = path.join(buildDir, '200.html');
  const source = await readFile(fallbackPath, 'utf8');
  const { html, bootstrapScript } = transformFallbackHtml(source);

  await writeFile(fallbackPath, html);
  await writeFile(path.join(buildDir, 'index.html'), html);
  await writeFile(path.join(buildDir, 'bootstrap.js'), bootstrapScript);
}
