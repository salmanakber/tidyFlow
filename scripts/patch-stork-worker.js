const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const storkSrc = path.resolve(root, 'node_modules/stork-live/src');
const target = path.join(storkSrc, 'gpu.js');
const orderSrc = path.join(storkSrc, 'order.js');
const workerSrc = path.join(storkSrc, 'orderWorker.js');
const publicWorker = path.resolve(root, 'public/stork-live/orderWorker.js');

const marker = "new Worker('/stork-live/orderWorker.js')";
const original = `      const wu = new URL('./orderWorker.js', import.meta.url)
      // a page may not start a worker from another site (a CDN, say), so in that case start one that imports it
      // Chrome refuses at once and Firefox only reports it later, after the arrays below have been handed over, so decide up front.
      const viaImport = () => new Worker(URL.createObjectURL(new Blob([\`import \${JSON.stringify(wu.href)}\`], { type: 'text/javascript' })), { type: 'module' })
      if (wu.origin !== self.location.origin) this.worker = viaImport()
      else try { this.worker = new Worker(wu, { type: 'module' }) } catch (e) { this.worker = viaImport() }`;
const previousPatch = `      const bundledWorker = new URL('./orderWorker.js', import.meta.url)
      // Next.js rewrites asset URLs and blanks their origin. Resolve against the page so the worker stays same-origin.
      const wu = new URL(bundledWorker.href || String(bundledWorker), self.location.href)
      // a page may not start a worker from another site (a CDN, say), so in that case start one that imports it
      // Chrome refuses at once and Firefox only reports it later, after the arrays below have been handed over, so decide up front.
      const viaImport = () => new Worker(URL.createObjectURL(new Blob([\`import \${JSON.stringify(wu.href)}\`], { type: 'text/javascript' })), { type: 'module' })
      if (wu.origin !== self.location.origin) this.worker = viaImport()
      else try { this.worker = new Worker(wu.href, { type: 'module' }) } catch (e) { this.worker = viaImport() }`;
const patched = `      // Next.js production builds minify emitted JS assets as classic scripts, which breaks a module worker.
      // Start the self-contained classic worker served from the public folder.
      this.worker = new Worker('/stork-live/orderWorker.js')`;

function writePublicWorker() {
  if (!fs.existsSync(orderSrc) || !fs.existsSync(workerSrc)) return;
  const order = fs
    .readFileSync(orderSrc, 'utf8')
    .replace(/^export /gm, '');
  const worker = fs
    .readFileSync(workerSrc, 'utf8')
    .replace(/^import .+ from ['"]\.\/order\.js['"]\s*$/m, '');
  fs.mkdirSync(path.dirname(publicWorker), { recursive: true });
  fs.writeFileSync(
    publicWorker,
    `// Classic worker for Next.js production builds. Generated from stork-live.\n${order}\n${worker}`
  );
}

writePublicWorker();

if (!fs.existsSync(target)) process.exit(0);
const source = fs.readFileSync(target, 'utf8');
if (source.includes(marker)) process.exit(0);
if (source.includes(previousPatch)) {
  fs.writeFileSync(target, source.replace(previousPatch, patched));
  process.exit(0);
}
if (source.includes(original)) {
  fs.writeFileSync(target, source.replace(original, patched));
  process.exit(0);
}
console.warn('stork-live worker patch skipped: gpu.js no longer matches stork-live 0.2.4');
