import test from 'node:test';
import assert from 'node:assert/strict';
import { generateCask } from './generate-homebrew-cask.mjs';

const values = {
  version: '0.9.2',
  armUrl: 'https://github.com/duongtruongdp/ND-ImgConverter/releases/download/v0.9.2/ND-Image-Converter_0.9.2_macos-arm64.dmg',
  armSha256: 'a'.repeat(64),
  intelUrl: 'https://github.com/duongtruongdp/ND-ImgConverter/releases/download/v0.9.2/ND-Image-Converter_0.9.2_macos-x64.dmg',
  intelSha256: 'b'.repeat(64),
};

test('generates architecture-aware cask content without unchecked downloads', () => {
  const cask = generateCask(values);
  assert.match(cask, /sha256 arm: "a{64}", intel: "b{64}"/);
  assert.match(cask, /url arm:/);
  assert.match(cask, /ND Image Converter\.app/);
});

test('rejects unresolved URLs and checksums', () => {
  assert.throws(() => generateCask({ ...values, armUrl: '<verified-arm64-dmg-url>' }), /unresolved/i);
  assert.throws(() => generateCask({ ...values, intelSha256: 'not-a-checksum' }), /64-character SHA-256/i);
  assert.throws(() => generateCask({ ...values, armUrl: 'https://github.com/other/project/releases/download/v0.9.2/app.dmg' }), /official GitHub release asset/i);
});
