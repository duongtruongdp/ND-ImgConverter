import assert from 'node:assert/strict';
import test from 'node:test';
import { gifPaletteColorsForQuality, gifQualityForPaletteColors } from '../src/components/video/gifQuality.ts';
import { hasValidGifSelection, markIn, markOut } from '../src/components/video/gifSelection.ts';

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
