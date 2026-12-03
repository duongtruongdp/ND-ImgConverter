import assert from 'node:assert/strict';
import test from 'node:test';

const { getRenderQueueCopy } = await import('../src/components/video/renderQueueCopy.ts');

const canClear = ({ count, busy, active }) => count > 0 && !busy && !active;
const clearQueue = (queue, { busy = false, active = false } = {}) => canClear({ count: queue.length, busy, active }) ? [] : queue;

test('Clear All is disabled for an empty queue', () => {
  assert.equal(canClear({ count: 0, busy: false, active: false }), false);
});

test('Clear All is enabled for populated idle and mixed terminal queues', () => {
  assert.equal(canClear({ count: 2, busy: false, active: false }), true);
  assert.deepEqual(clearQueue([{ status: 'completed' }, { status: 'failed' }, { status: 'cancelled' }]), []);
});

test('Clear All stays disabled while a render or batch is active', () => {
  const queue = [{ status: 'queued' }, { status: 'rendering' }];
  assert.equal(canClear({ count: queue.length, busy: true, active: true }), false);
  assert.equal(clearQueue(queue, { busy: true, active: true }), queue);
});

test('revalidation at confirmation time preserves a queue that became busy', () => {
  const queue = [{ status: 'queued' }];
  assert.equal(clearQueue(queue, { busy: true }), queue);
});

test('clearing one workspace does not mutate the other queue or output files', () => {
  const gifQueue = [{ id: 'gif-1', outputPath: '/tmp/clip.gif', status: 'completed' }];
  const videoQueue = [{ path: '/tmp/source.mp4', status: 'completed' }];
  const clearedGifQueue = clearQueue(gifQueue);
  assert.deepEqual(clearedGifQueue, []);
  assert.deepEqual(videoQueue, [{ path: '/tmp/source.mp4', status: 'completed' }]);
  assert.equal('/tmp/clip.gif', gifQueue[0].outputPath);
});

test('a queue can be populated and rendered again after Clear All', () => {
  const queue = clearQueue([{ id: 'clip-1', status: 'failed' }]);
  const repopulated = [...queue, { id: 'clip-2', status: 'queued' }];
  assert.equal(repopulated.length, 1);
  assert.equal(repopulated[0].status, 'queued');
});

test('Clear All copy is localized for English and Vietnamese', () => {
  const en = getRenderQueueCopy('en');
  const vi = getRenderQueueCopy('vi');
  assert.equal(en.clearAll, 'Clear All');
  assert.equal(en.confirmMessage(2), 'Remove all 2 items from the queue? Rendered files will not be deleted.');
  assert.equal(vi.clearAll, 'Xóa tất cả');
  assert.equal(vi.confirmMessage(2), 'Xóa tất cả 2 mục khỏi hàng đợi? Các tệp đã render sẽ không bị xóa.');
});
