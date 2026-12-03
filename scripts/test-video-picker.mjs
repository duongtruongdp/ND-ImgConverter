import assert from 'node:assert/strict';
import test from 'node:test';
import { getVideoDialogFilter, SUPPORTED_VIDEO_EXTENSIONS, supportedVideoPath } from '../src/components/video/videoPicker.ts';

test('video picker uses native-dialog extensions and validates selected paths', () => {
  const filter = getVideoDialogFilter();
  assert.deepEqual(filter.extensions, [...SUPPORTED_VIDEO_EXTENSIONS]);
  assert.ok(!filter.extensions.includes('public.movie'));
  assert.equal(supportedVideoPath('/tmp/clip.MP4'), true);
  assert.equal(supportedVideoPath('/tmp/clip.txt'), false);
});
