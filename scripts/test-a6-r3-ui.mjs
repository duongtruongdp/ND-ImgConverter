import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const app = read('src/App.tsx');
const styles = read('src/App.css');
const videoConverter = read('src/components/video/VideoConverterTab.tsx');

test('Image Converter exposes one Convert label and keeps the shortcut accessible', () => {
  assert.match(app, /<span>Convert<\/span>/);
  assert.doesNotMatch(app, /Convert \(\{getShortcutLabel\('general\.startBatch'\)\}\)/);
  assert.match(app, /title=\{`Convert files \(\$\{getShortcutLabel\('general\.startBatch'\)\}\)`\}/);
});

test('Ready status is neutral and has no dark error override', () => {
  assert.match(styles, /\.app-status-ready\s*\{[\s\S]*?var\(--theme-surface-muted\)/);
  const darkReady = styles.match(/:root\[data-theme='dark'\] \.app-status-ready\s*\{([\s\S]*?)\}/)?.[0] || '';
  assert.match(darkReady, /var\(--theme-surface-strong\)/);
  assert.doesNotMatch(darkReady, /127 29|fca5a5|248 113/);
});

test('Video Converter keeps settings above the queue and Render All in the footer', () => {
  assert.ok(videoConverter.indexOf('Conversion Settings') < videoConverter.indexOf('Render Queue'));
  assert.match(videoConverter, /video-converter-footer[\s\S]*?Render All/);
  assert.match(videoConverter, /app-shared-slider/);
});
