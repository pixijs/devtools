import AdmZip from 'adm-zip';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Zips the production chrome extension build into `.upload/chrome.zip`.
 * Cross-platform replacement for `mkdir -p .upload && zip -r chrome.zip ... && mv chrome.zip ...`
 */
const source = path.join(process.cwd(), 'packages/devtool-chrome/dist/chrome');
const outDir = path.join(process.cwd(), '.upload');
const outFile = path.join(outDir, 'chrome.zip');

if (!fs.existsSync(path.join(source, 'manifest.json'))) {
  console.error(`No extension build found in ${source}, run the chrome build first.`);
  process.exit(1);
}

fs.mkdirSync(outDir, { recursive: true });
fs.rmSync(outFile, { force: true });

// the manifest has to be at the root of the zip for the chrome web store
const zip = new AdmZip();
zip.addLocalFolder(source);
zip.writeZip(outFile);

console.log(`Created ${path.relative(process.cwd(), outFile)} (${zip.getEntries().length} entries)`);
