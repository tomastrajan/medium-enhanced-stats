import { describe, it, expect } from 'vitest';
import { transformFallbackHtml } from '../scripts/postbuild.mjs';

const fixture = `<!doctype html><html><head><link href="/_app/immutable/assets/0.css" rel="stylesheet"></head><body><div id="app" style="display: contents"><script>
{ __sveltekit_x = { base: "" }; const element = document.currentScript.parentElement; import("/_app/immutable/entry/start.X.js").then(async (kit) => { kit.init(__sveltekit_x); }); }
</script></div></body></html>`;

describe('transformFallbackHtml', () => {
  it('externalizes the SvelteKit bootstrap script for MV3 CSP and uses relative URLs', () => {
    const { html, bootstrapScript } = transformFallbackHtml(fixture);
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    expect(html).toContain('<script type="module" src="./bootstrap.js"></script>');
    expect(html).toContain('href="./_app/immutable/assets/0.css"');
    expect(bootstrapScript).toContain("document.getElementById('app')");
    expect(bootstrapScript).not.toContain('document.currentScript');
    expect(bootstrapScript).toContain('import("./_app/immutable/entry/start.X.js")');
  });

  it('throws when there is no inline bootstrap script', () => {
    expect(() => transformFallbackHtml('<html><body>no script</body></html>')).toThrow(/inline bootstrap/i);
  });
});
