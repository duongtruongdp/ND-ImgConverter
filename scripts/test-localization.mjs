import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const enSource = fs.readFileSync('src/i18n/en.ts', 'utf8');
const viSource = fs.readFileSync('src/i18n/vi.ts', 'utf8');
const settingsSource = fs.readFileSync('src/stores/settingsStore.ts', 'utf8');
const shortcutSource = fs.readFileSync('src/shortcuts/shortcutRegistry.ts', 'utf8');
const selectorSource = fs.readFileSync('src/components/settings/LanguageSelector.tsx', 'utf8');
const appSource = fs.readFileSync('src/App.tsx', 'utf8');
const videoGifSource = fs.readFileSync('src/components/video/VideoToGifTab.tsx', 'utf8');
const grabStillsSource = fs.readFileSync('src/components/video/GrabStillsTab.tsx', 'utf8');
const automationSource = fs.readFileSync('src/components/automation/AutomationTab.tsx', 'utf8');
const watermarkSource = fs.readFileSync('src/components/WatermarkAndMetaPanel/WatermarkAndMetaPanel.tsx', 'utf8');

const keys = (source) => [...source.matchAll(/^\s*'([^']+)':/gm)].map((match) => match[1]);

test('English and Vietnamese dictionaries have matching keys', () => {
  assert.deepEqual(keys(viSource).sort(), keys(enSource).sort());
});

test('locale preference is persisted with a safe English default', () => {
  assert.match(settingsSource, /language:\s*'en'/);
  assert.match(settingsSource, /setLanguage:\s*\(language\)/);
  assert.match(settingsSource, /name:\s*'nd-image-converter-settings'/);
  assert.match(settingsSource, /language:\s*restored\.language === 'vi' \? 'vi' : 'en'/);
});

test('shortcut locale follows the authoritative application preference', () => {
  assert.match(shortcutSource, /nd-image-converter-settings/);
  assert.doesNotMatch(shortcutSource, /navigator\.language/);
});

test('language selector uses the shared custom dropdown', () => {
  assert.match(selectorSource, /<Dropdown/);
  assert.match(selectorSource, /LOCALE_OPTIONS/);
  assert.match(selectorSource, /setLanguage/);
});

test('Vietnamese dictionary contains required user-facing terminology', () => {
  for (const phrase of ['Ngôn ngữ', 'Chuyển đổi ảnh', 'Hàng đợi render', 'Cập nhật ứng dụng', 'Ủng hộ tác giả']) {
    assert.ok(viSource.includes(phrase), `missing Vietnamese phrase: ${phrase}`);
  }
});

test('workspace migrations use the shared translator and compact responsive navigation', () => {
  assert.match(appSource, /nav\.imageConverterCompact/);
  assert.match(appSource, /whitespace-nowrap/);
  assert.match(selectorSource, /min-w-\[160px\]/);
  assert.match(videoGifSource, /useTranslation/);
  assert.match(videoGifSource, /video\.settingsHeading/);
  assert.match(grabStillsSource, /useTranslation/);
  assert.match(automationSource, /automation\.start/);
  assert.match(watermarkSource, /watermark\.overlay/);
});
