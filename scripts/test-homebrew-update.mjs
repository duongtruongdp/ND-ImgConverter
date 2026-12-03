import test from 'node:test';
import assert from 'node:assert/strict';
import { checkHomebrewAvailability, parsePublishedCask } from '../src/components/updater/homebrewService.ts';

const release = {
  version: '0.9.2',
  target: 'macos-arm64',
  installer: null,
  checksumAsset: null,
  release: { tag_name: 'v0.9.2', html_url: 'https://github.com/duongtruongdp/ND-ImgConverter/releases/tag/v0.9.2', draft: false, prerelease: false },
  releaseNotes: '',
};

const publishedCask = `cask "nd-image-converter" do
  version "0.9.2"
  sha256 arm: "${'a'.repeat(64)}", intel: "${'b'.repeat(64)}"
  url arm: "https://github.com/duongtruongdp/ND-ImgConverter/releases/download/v0.9.2/ND-Image-Converter_0.9.2_macos-arm64.dmg", intel: "https://github.com/duongtruongdp/ND-ImgConverter/releases/download/v0.9.2/ND-Image-Converter_0.9.2_macos-x64.dmg"
end`;

test('parses architecture-aware published cask metadata', () => {
  const parsed = parsePublishedCask(publishedCask);
  assert.equal(parsed?.version, '0.9.2');
  assert.match(parsed?.armUrl ?? '', /macos-arm64\.dmg$/);
});

test('reports pending publication when the official cask is unavailable', async () => {
  const availability = await checkHomebrewAvailability({ update: release, target: 'macos-arm64', fetchImpl: async () => new Response('', { status: 404 }) });
  assert.equal(availability, 'pending');
});

test('does not expose a Homebrew upgrade for mismatched cask metadata', async () => {
  const availability = await checkHomebrewAvailability({ update: release, target: 'macos-arm64', fetchImpl: async () => new Response(publishedCask.replace('0.9.2', '0.9.1'), { status: 200 }) });
  assert.equal(availability, 'unknown');
});
