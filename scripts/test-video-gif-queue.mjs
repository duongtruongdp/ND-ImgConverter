import assert from 'node:assert/strict';
import test from 'node:test';

const { hasDeterminateProgress, summarizeQueue } = await import('../src/components/video/renderQueueState.ts');

test('queue summary does not report all done while work is active or pending', () => {
  const summary = summarizeQueue(['completed', 'rendering']);
  assert.equal(summary.rendering, 1);
  assert.equal(summary.allDone, false);
  assert.equal(summary.renderable, 0);
});

test('queue summary separates cancelled and failed work from successful completion', () => {
  const summary = summarizeQueue(['completed', 'failed', 'cancelled', 'queued']);
  assert.deepEqual(summary, { queued: 1, rendering: 0, completed: 1, failed: 1, cancelled: 1, renderable: 3, allDone: false });
});

test('determinate progress is shown only after a reliable intermediate value exists', () => {
  assert.equal(hasDeterminateProgress(undefined), false);
  assert.equal(hasDeterminateProgress(0), false);
  assert.equal(hasDeterminateProgress(0.5), true);
  assert.equal(hasDeterminateProgress(1), false);
});
