import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildUnsignedManifest } from './prepare-engine-manifest.mjs';

test('engine manifest builder binds approved target metadata and artifact hashes', () => {
  const manifest = buildUnsignedManifest({ artifactDir: 'src-tauri/binaries', target: 'aarch64-apple-darwin', baseUrl: 'https://updates.example.invalid' });
  assert.equal(manifest.schemaVersion, 2);
  assert.equal(manifest.assets.length, 5);
  assert.equal(manifest.assets.find((asset) => asset.engine === 'ffmpeg').architecture, 'arm64');
  assert.equal(manifest.assets.find((asset) => asset.engine === 'ffmpeg').companions[0], 'ffprobe');
  for (const asset of manifest.assets) {
    assert.match(asset.downloadUrl, /^https:\/\//);
    assert.match(asset.sha256, /^[a-f0-9]{64}$/);
    assert.ok(asset.sizeBytes > 0);
  }
});

test('engine manifest builder uses the target platform for executable suffixes', () => {
  const artifactDir = mkdtempSync(join(tmpdir(), 'nd-engine-manifest-'));
  try {
    for (const name of ['ffmpeg.exe', 'ffprobe.exe', 'yt-dlp.exe', 'gallery-dl.exe', 'bgutil-pot.exe']) {
      writeFileSync(join(artifactDir, name), `test-${name}`);
    }
    const manifest = buildUnsignedManifest({
      artifactDir,
      target: 'x86_64-pc-windows-msvc',
      baseUrl: 'https://updates.example.invalid',
      channel: 'production',
    });
    assert.equal(manifest.channel, 'production');
    assert.deepEqual(manifest.assets.map((asset) => asset.fileName), [
      'ffmpeg.exe', 'ffprobe.exe', 'yt-dlp.exe', 'gallery-dl.exe', 'bgutil-pot.exe',
    ]);
  } finally {
    rmSync(artifactDir, { recursive: true, force: true });
  }
});

test('engine manifest builder uses a 30-day production window and preserves the 7-day staging default', () => {
  const publishedAt = 1_800_000_000;
  const production = buildUnsignedManifest({
    artifactDir: 'src-tauri/binaries',
    target: 'aarch64-apple-darwin',
    baseUrl: 'https://updates.example.invalid',
    channel: 'production',
    publishedAt,
  });
  const staging = buildUnsignedManifest({
    artifactDir: 'src-tauri/binaries',
    target: 'aarch64-apple-darwin',
    baseUrl: 'https://updates.example.invalid',
    channel: 'staging',
    publishedAt,
  });
  assert.equal(production.expiresAt - production.publishedAt, 30 * 24 * 60 * 60);
  assert.equal(staging.expiresAt - staging.publishedAt, 7 * 24 * 60 * 60);
});
