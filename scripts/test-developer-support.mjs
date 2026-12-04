import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = new URL('..', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');
const digest = async (path) => createHash('sha256').update(await readFile(new URL(path, root))).digest('hex');

const component = await read('src/components/settings/DeveloperSupportSection.tsx');
const app = await read('src/App.tsx');
const capability = await read('src-tauri/capabilities/default.json');
const english = await read('src/i18n/en.ts');
const vietnamese = await read('src/i18n/vi.ts');

assert.match(component, /aria-expanded=\{expanded\}/);
assert.match(component, /navigator\.clipboard\.writeText\(provider\.value\)/);
assert.match(component, /openUrl\('https:\/\/duongtruongdp\.net'\)/);
assert.match(component, /type ActionError = 'copy' \| 'website' \| null/);
assert.match(component, /setActionError\('copy'\)/);
assert.match(component, /setActionError\('website'\)/);
assert.match(component, /websiteFailed/);
assert.doesNotMatch(component, /openWebsite[\s\S]*setActionError\('copy'\)/);
assert.match(component, /155917962/);
assert.match(component, /0934121362/);
assert.match(english, /Support the Developer/);
assert.match(vietnamese, /Ủng hộ tác giả/);
assert.match(english, /Enlarge QR code/);
assert.match(vietnamese, /Mở rộng mã QR/);
assert.match(app, /DeveloperSupportSection/);
assert.match(capability, /https:\/\/duongtruongdp\.net/);

assert.equal(await digest('assets/distribution/donation/momo-qr.png'), 'aa313f45068a5b540630661d212ca556b3648bb207d3ab1f05de343e4cdd4409');
assert.equal(await digest('assets/distribution/donation/vpbank-qr-clean.png'), '5bd4ef6fed0c03acbee5d10b613521fb6ef15c76d3b66980f7bee0ac1be18102');
console.log('developer support checks: PASS');
