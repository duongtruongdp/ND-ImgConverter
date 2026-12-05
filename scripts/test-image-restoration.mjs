import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = (path) => fs.readFileSync(path, 'utf8');
const app = read('src/App.tsx');
const panel = read('src/components/WatermarkAndMetaPanel/WatermarkAndMetaPanel.tsx');
const settings = read('src/stores/settingsStore.ts');
const english = read('src/i18n/en.ts');
const vietnamese = read('src/i18n/vi.ts');
const pipeline = read('src-tauri/src/engine/pipeline.rs');
const watermark = read('src-tauri/src/watermark.rs');
const metadata = read('src-tauri/src/engine/metadata.rs');

test('Image workspace restores the Watermark & Metadata control and typed payload', () => {
  assert.match(app, /WatermarkAndMetaPanel/);
  assert.match(app, /stripMetadata:\s*settings\.stripMetadata/);
  assert.match(app, /watermark:\s*settings\.watermark/);
  assert.match(app, /watermark\.menuLabel/);
  assert.match(app, /watermarkMenuRef/);
  assert.match(app, /watermarkButtonRef\.current\?\.focus/);
});

test('watermark settings remain persisted and independent of image presets', () => {
  assert.match(settings, /stripMetadata:\s*boolean/);
  assert.match(settings, /watermark:\s*WatermarkConfig/);
  assert.match(settings, /stripMetadata:\s*true/);
  assert.match(settings, /name:\s*'nd-image-converter-settings'/);
  const presetBlock = settings.slice(settings.indexOf('applyPreset:'), settings.indexOf('setStripMetadata:'));
  assert.doesNotMatch(presetBlock, /stripMetadata|watermark/);
});

test('English and Vietnamese restoration labels are present', () => {
  assert.match(english, /'watermark\.menuLabel':\s*'Watermark & Metadata'/);
  assert.match(vietnamese, /'watermark\.menuLabel':\s*'Watermark & Metadata'/);
  assert.match(panel, /watermark\.metadataPreservationNotice/);
});

test('watermark failures and explicit metadata sanitization are active in Rust', () => {
  assert.match(pipeline, /apply_watermark\(&mut current_img, wm_config\)/);
  assert.match(pipeline, /Watermark processing failed/);
  assert.match(pipeline, /enforce_strip_metadata\(&output_path, &options\.format\)/);
  assert.match(watermark, /Could not decode logo watermark/);
  assert.match(watermark, /no logo file was selected/);
  assert.match(metadata, /strip_jpeg_metadata/);
  assert.match(metadata, /strip_png_metadata/);
  assert.match(metadata, /strip_webp_metadata/);
  assert.match(metadata, /APP2 is intentionally preserved/);
});

test('R10 forwards the selected color-space policy and keeps the compact panel contract', () => {
  assert.match(app, /colorSpace:\s*settings\.colorSpace/);
  assert.match(app, /settings\.preserveSource/);
  assert.match(app, /settings\.srgb/);
  assert.match(panel, /watermark\.stripMetadata/);
  assert.match(panel, /watermark\.overlay/);
  assert.match(panel, /watermark\.preview/);
  assert.match(panel, /--slider-progress/);
  assert.match(panel, /positionTopLeft/);
  assert.doesNotMatch(panel, /16:9 Canvas/);
  assert.match(settings, /textContent:\s*'ND MediaFlow'/);
  assert.match(english, /'watermark\.stripMetadata': 'Strip Metadata'/);
  assert.match(english, /'watermark\.overlay': 'Watermark'/);
  assert.match(english, /'watermark\.preview': 'Preview'/);
});

test('R10 connects ICC extraction, orientation normalization, transform errors, and output tagging', () => {
  assert.match(pipeline, /extract_embedded_icc\(input_path\)/);
  assert.match(pipeline, /decoder\s*\.orientation\(\)/);
  assert.match(pipeline, /image\.apply_orientation\(orientation\)/);
  assert.match(pipeline, /apply_color_transform\(resized_img, &target_color_space, source_icc\.as_deref\(\)\)/);
  assert.match(pipeline, /embed_icc_profile\(&output_path, &options\.format, profile\)/);
  assert.match(pipeline, /describe_color_profile\(path\)/);
  const color = read('src-tauri/src/engine/color.rs');
  assert.match(color, /Embedded ICC profile is invalid or unsupported/);
  assert.match(color, /pub fn output_icc_profile/);
  assert.match(metadata, /pub fn extract_embedded_icc/);
  assert.match(metadata, /pub fn describe_color_profile/);
  assert.match(metadata, /fn embed_png_icc/);
  assert.match(metadata, /fn embed_webp_icc/);
});
