const fs = require('fs');
const path = require('path');

const target = path.resolve(__dirname, '../node_modules/stork-live/src/gpu.js');
const marker = 'const bundledWorker = new URL(\'./orderWorker.js\', import.meta.url)';
const original = `      const wu = new URL('./orderWorker.js', import.meta.url)
      // a page may not start a worker from another site (a CDN, say), so in that case start one that imports it
      // Chrome refuses at once and Firefox only reports it later, after the arrays below have been handed over, so decide up front.
      const viaImport = () => new Worker(URL.createObjectURL(new Blob([\`import \${JSON.stringify(wu.href)}\`], { type: 'text/javascript' })), { type: 'module' })
      if (wu.origin !== self.location.origin) this.worker = viaImport()
      else try { this.worker = new Worker(wu, { type: 'module' }) } catch (e) { this.worker = viaImport() }`;
const patched = `      const bundledWorker = new URL('./orderWorker.js', import.meta.url)
      // Next.js rewrites asset URLs and blanks their origin. Resolve against the page so the worker stays same-origin.
      const wu = new URL(bundledWorker.href || String(bundledWorker), self.location.href)
      // a page may not start a worker from another site (a CDN, say), so in that case start one that imports it
      // Chrome refuses at once and Firefox only reports it later, after the arrays below have been handed over, so decide up front.
      const viaImport = () => new Worker(URL.createObjectURL(new Blob([\`import \${JSON.stringify(wu.href)}\`], { type: 'text/javascript' })), { type: 'module' })
      if (wu.origin !== self.location.origin) this.worker = viaImport()
      else try { this.worker = new Worker(wu.href, { type: 'module' }) } catch (e) { this.worker = viaImport() }`;

if (!fs.existsSync(target)) process.exit(0);
const source = fs.readFileSync(target, 'utf8');
if (source.includes(marker)) process.exit(0);
if (!source.includes(original)) {
  console.warn('stork-live worker patch skipped: gpu.js no longer matches stork-live 0.2.4');
  process.exit(0);
}
fs.writeFileSync(target, source.replace(original, patched));
