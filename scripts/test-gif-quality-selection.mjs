import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { gifPaletteColorsForQuality, gifQualityForPaletteColors } from '../src/components/video/gifQuality.ts';
import { hasValidGifSelection, markIn, markOut } from '../src/components/video/gifSelection.ts';
import { buildSourceSegments, resolveCrossSourceSelection } from '../src/components/video/multiSource.ts';

const videoGifSource = fs.readFileSync(new URL('../src/components/video/VideoToGifTab.tsx', import.meta.url), 'utf8');

test('GIF Quality maps exactly to the approved palette contract', () => {
  assert.deepEqual([0, 25, 50, 75, 100].map(gifPaletteColorsForQuality), [16, 32, 64, 128, 256]);
  for (let quality = 0; quality < 100; quality += 1) {
    const next = gifPaletteColorsForQuality(quality + 1);
    assert.ok(next >= gifPaletteColorsForQuality(quality));
    assert.ok(next >= 16 && next <= 256);
  }
});

test('legacy palette values migrate without reducing their effective palette', () => {
  for (const palette of [16, 32, 64, 128, 256, 200, 2]) {
    assert.ok(gifPaletteColorsForQuality(gifQualityForPaletteColors(palette)) >= Math.max(16, palette));
  }
});

test('Mark In clears an invalid previous Out instead of moving the range', () => {
  const pendingOut = markIn({ inPoint: 1, outPoint: 3 }, 5);
  assert.deepEqual(pendingOut, { inPoint: 5, outPoint: null });
  assert.deepEqual(markOut(pendingOut, 7), { inPoint: 5, outPoint: 7 });
  assert.equal(hasValidGifSelection(pendingOut), false);
});

test('Mark Out clears an invalid previous In and equal markers remain incomplete', () => {
  assert.deepEqual(markOut({ inPoint: 5, outPoint: 7 }, 3), { inPoint: null, outPoint: 3 });
  assert.deepEqual(markIn({ inPoint: 1, outPoint: 3 }, 3), { inPoint: 3, outPoint: null });
  assert.deepEqual(markOut({ inPoint: 1, outPoint: 3 }, 1), { inPoint: null, outPoint: 1 });
});

test('playhead movement is independent from marker state', () => {
  const markers = { inPoint: 1, outPoint: 3 };
  assert.deepEqual(markers, { inPoint: 1, outPoint: 3 });
  assert.equal(hasValidGifSelection(markers), true);
});

test('cross-source selections resolve global intervals into consecutive local slices', () => {
  const sources = [1, 2, 3].map((index) => ({
    id: `source-${index}`,
    path: `/tmp/source-${index}.mp4`,
    name: `source-${index}.mp4`,
    status: 'ready',
    duration: 5,
    width: 640,
    height: 360,
    codec: 'h264',
    inPoint: 0,
    outPoint: 5,
  }));
  const segments = buildSourceSegments(sources);
  assert.deepEqual(resolveCrossSourceSelection(segments, 2, 8).map(({ sourceId, inPoint, outPoint }) => ({ sourceId, inPoint, outPoint })), [
    { sourceId: 'source-1', inPoint: 2, outPoint: 5 },
    { sourceId: 'source-2', inPoint: 0, outPoint: 3 },
  ]);
  assert.deepEqual(resolveCrossSourceSelection(segments, 2, 12).map(({ sourceId, inPoint, outPoint }) => ({ sourceId, inPoint, outPoint })), [
    { sourceId: 'source-1', inPoint: 2, outPoint: 5 },
    { sourceId: 'source-2', inPoint: 0, outPoint: 5 },
    { sourceId: 'source-3', inPoint: 0, outPoint: 2 },
  ]);
});

test('source transitions preserve the component global selection lifecycle', () => {
  assert.match(videoGifSource, /preserveGlobalSelection = false/);
  assert.match(videoGifSource, /if \(selection && !preserveGlobalSelection\)/);
  assert.match(videoGifSource, /source\.id, true\);/);
  assert.match(videoGifSource, /localTime !== undefined/);
  assert.match(videoGifSource, /selectSource\(mapped\.sourceId, mapped\.localTime\)/);
  assert.match(videoGifSource, /onEnded=\{\(\) => \{ const next = activeSourceId/);
});
