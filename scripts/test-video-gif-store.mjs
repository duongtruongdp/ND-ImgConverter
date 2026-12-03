import assert from 'node:assert/strict';
import test from 'node:test';
const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: (key) => storage.delete(key),
};
globalThis.window = { localStorage: globalThis.localStorage };
const { useVideoGifStore } = await import('../src/stores/videoGifStore.ts');
const { buildSourceSegments, canvasDimensions, globalToLocalTime, localToGlobalTime, nextSourceId, resolveCrossSourceSelection, totalSourceDuration } = await import('../src/components/video/multiSource.ts');

const item = (overrides = {}) => ({
  id: 'clip-1',
  sourcePath: '/tmp/source.mp4',
  sourceName: 'source.mp4',
  name: 'source_001.gif',
  inPoint: 1,
  outPoint: 3,
  width: 640,
  fps: 12,
  quality: 80,
  outputDirectory: '/tmp',
  status: 'queued',
  ...overrides,
});

test.beforeEach(() => useVideoGifStore.getState().clear());

test('queue keeps independent clip snapshots and explicit updates', () => {
  const store = useVideoGifStore.getState();
  store.add(item());
  store.update('clip-1', { inPoint: 2, outPoint: 4, width: 480, progress: 0.5 });
  const saved = useVideoGifStore.getState().queue[0];
  assert.equal(saved.inPoint, 2);
  assert.equal(saved.outPoint, 4);
  assert.equal(saved.width, 480);
  assert.equal(saved.progress, 0.5);
});

test('duplicate resets output state without mutating the source clip', () => {
  const store = useVideoGifStore.getState();
  store.add(item({ status: 'completed', outputPath: '/tmp/source_001.gif', progress: 1 }));
  store.duplicate('clip-1', 'source_001-copy.gif');
  const queue = useVideoGifStore.getState().queue;
  assert.equal(queue.length, 2);
  assert.equal(queue[0].status, 'completed');
  assert.equal(queue[1].status, 'queued');
  assert.equal(queue[1].outputPath, undefined);
  assert.notEqual(queue[0].id, queue[1].id);
});

test('clear completed preserves pending, failed, cancelled, and output files on survivors', () => {
  const store = useVideoGifStore.getState();
  store.add(item({ id: 'done', status: 'completed', outputPath: '/tmp/done.gif', progress: 1 }));
  store.add(item({ id: 'queued', status: 'queued' }));
  store.add(item({ id: 'failed', status: 'failed', error: 'failed' }));
  store.add(item({ id: 'cancelled', status: 'cancelled', error: 'cancelled', outputPath: '/tmp/old.gif' }));
  store.clearCompleted();
  const queue = useVideoGifStore.getState().queue;
  assert.deepEqual(queue.map((entry) => entry.id), ['queued', 'failed', 'cancelled']);
  assert.equal(queue.at(-1).outputPath, '/tmp/old.gif');
});

test('multi-source timeline maps global positions to source-local time', () => {
  const sources = [
    { id: 'a', path: '/tmp/a.mp4', name: 'a.mp4', status: 'ready', duration: 4, width: 640, height: 360, codec: 'h264', inPoint: 0, outPoint: 4 },
    { id: 'b', path: '/tmp/b.mp4', name: 'b.mp4', status: 'ready', duration: 2.5, width: 1280, height: 720, codec: 'h264', inPoint: 0, outPoint: 2.5 },
  ];
  const segments = buildSourceSegments(sources);
  assert.equal(totalSourceDuration(sources), 6.5);
  assert.deepEqual(globalToLocalTime(segments, 4.75), { sourceId: 'b', localTime: 0.75 });
  assert.equal(localToGlobalTime(segments, 'b', 2), 6);
  assert.equal(nextSourceId(segments, 'a', 1), 'b');
  assert.equal(nextSourceId(segments, 'a', -1), null);
});

test('cross-source ranges resolve exact boundaries without duplicate frames', () => {
  const sources = [
    { id: 'a', path: '/tmp/a.mp4', name: 'a.mp4', status: 'ready', duration: 8, width: 640, height: 360, codec: 'h264', inPoint: 0, outPoint: 8 },
    { id: 'b', path: '/tmp/b.mp4', name: 'b.mp4', status: 'ready', duration: 12, width: 360, height: 640, codec: 'h264', inPoint: 0, outPoint: 12 },
    { id: 'c', path: '/tmp/c.mp4', name: 'c.mp4', status: 'ready', duration: 6, width: 1280, height: 720, codec: 'h264', inPoint: 0, outPoint: 6 },
  ];
  const slices = resolveCrossSourceSelection(buildSourceSegments(sources), 5, 23);
  assert.deepEqual(slices.map(({ sourceId, inPoint, outPoint }) => ({ sourceId, inPoint, outPoint })), [
    { sourceId: 'a', inPoint: 5, outPoint: 8 },
    { sourceId: 'b', inPoint: 0, outPoint: 12 },
    { sourceId: 'c', inPoint: 0, outPoint: 3 },
  ]);
  assert.equal(slices.reduce((sum, slice) => sum + slice.outPoint - slice.inPoint, 0), 18);
  assert.deepEqual(resolveCrossSourceSelection(buildSourceSegments(sources), 1, 2).map((slice) => slice.sourceId), ['a']);
  assert.deepEqual(resolveCrossSourceSelection(buildSourceSegments(sources), 8, 8), []);
});

test('canvas dimensions honor source, fixed, custom and bounded ratios', () => {
  assert.deepEqual(canvasDimensions(640, 'first-source', 360, 640), { width: 640, height: 1138, ratio: 0.5625 });
  assert.deepEqual(canvasDimensions(640, '16:9', 360, 640), { width: 640, height: 360, ratio: 16 / 9 });
  assert.deepEqual(canvasDimensions(10000, 'custom', 640, 360, '1:1'), { width: 4096, height: 4096, ratio: 1 });
  assert.equal(canvasDimensions(640, 'custom', 640, 360, 'bad'), null);
});
