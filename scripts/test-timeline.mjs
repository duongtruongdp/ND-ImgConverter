import assert from 'node:assert/strict';
import test from 'node:test';
import {
  fitTimeline,
  clampVisibleRange,
  buildTimelineTicks,
  isValidSelection,
  moveInMarker,
  moveOutMarker,
  panTimeline,
  percentForTime,
  snapToFrame,
  timeFromPointer,
  zoomTimeline,
} from '../src/components/video/timeline.ts';

test('timeline ruler keeps major labels bounded and minor ticks unlabeled', () => {
  const ticks = buildTimelineTicks({ start: 0, end: 16 }, 1_600, 30);
  const major = ticks.filter((tick) => tick.major);
  assert.equal(major[0].edge, 'start');
  assert.equal(major.at(-1).edge, 'end');
  assert.ok(major.length <= 13);
  assert.ok(ticks.some((tick) => !tick.major));
  assert.ok(ticks.every((tick, index) => index === 0 || tick.value >= ticks[index - 1].value));
});

test('timeline ruler adapts to short zoomed ranges without duplicate edge labels', () => {
  const ticks = buildTimelineTicks({ start: 0.333, end: 0.5 }, 900, 30);
  const labels = ticks.filter((tick) => tick.major);
  assert.equal(labels.filter((tick) => tick.edge === 'start').length, 1);
  assert.equal(labels.filter((tick) => tick.edge === 'end').length, 1);
  assert.ok(labels.length <= 13);
  assert.ok(labels.every((tick) => tick.value >= 0.333 && tick.value <= 0.5));
  assert.ok(labels.every((tick) => tick.withMilliseconds));
});

test('zoom keeps the anchor timestamp stable', () => {
  const zoomed = zoomTimeline(fitTimeline(900), 900, 2, 450);
  assert.deepEqual(zoomed, { start: 225, end: 675 });
});

test('zoom remains stable across ordinary timeline duration updates', () => {
  const zoomed = zoomTimeline(fitTimeline(60), 60, 4, 30);
  assert.deepEqual(clampVisibleRange(zoomed, 120), zoomed);
  assert.deepEqual(clampVisibleRange({ start: 45, end: 75 }, 60), { start: 30, end: 60 });
});
test('zoom clamps at both source boundaries and supports long media', () => {
  assert.deepEqual(zoomTimeline(fitTimeline(900), 900, 4, 0), { start: 0, end: 225 });
  assert.deepEqual(zoomTimeline(fitTimeline(86_400), 86_400, 2, 86_400), { start: 43_200, end: 86_400 });
});

test('playhead-centered zoom preserves marker timestamps and coordinate precision', () => {
  const range = { start: 10, end: 20 };
  const zoomed = zoomTimeline(range, 90, 2, 15);
  assert.deepEqual(zoomed, { start: 12.5, end: 17.5 });
  assert.equal(percentForTime(13, zoomed), 10);
  assert.equal(percentForTime(17, zoomed), 90);
});

test('short media and repeated zoom-fit cycles remain bounded', () => {
  const short = fitTimeline(0.25);
  let range = short;
  for (let index = 0; index < 20; index += 1) range = zoomTimeline(range, 0.25, 2, 0.125);
  assert.ok(Math.abs((range.end - range.start) - 0.001) < 1e-9);
  assert.ok(Math.abs((range.start + range.end) / 2 - 0.125) < 1e-9);
  assert.deepEqual(fitTimeline(0.25), { start: 0, end: 0.25 });
});

test('pan clamps at both boundaries without changing visible span', () => {
  const range = { start: 20, end: 40 };
  assert.deepEqual(panTimeline(range, 60, -10_000, 1_000), { start: 0, end: 20 });
  assert.deepEqual(panTimeline(range, 60, 10_000, 1_000), { start: 40, end: 60 });
  assert.deepEqual(panTimeline(range, 60, 100, 1_000), { start: 22, end: 42 });
});

test('pointer mapping uses the visible range, not the full source duration', () => {
  assert.equal(timeFromPointer(50, { left: 0, width: 100 }, { start: 10, end: 20 }, 900), 15);
});

test('the same percentage is used for ruler, playhead, selection and markers', () => {
  const range = { start: 0, end: 5 };
  const position = percentForTime(2.25, range);
  assert.equal(position, 45);
  assert.equal(timeFromPointer(45, { left: 0, width: 100 }, range, 5), 2.25);
});

test('frame snapping and selection validation are deterministic', () => {
  assert.equal(snapToFrame(0.34, 30, 900), 1 / 3);
  assert.equal(isValidSelection(10, 13, 900), true);
  assert.equal(isValidSelection(13, 13, 900), false);
  assert.equal(isValidSelection(-1, 4, 900), false);
});

test('sequential marker edits move the opposite marker instead of clamping the new edit', () => {
  assert.deepEqual(moveInMarker(8, 5, 10), { inPoint: 8, outPoint: 8 });
  assert.deepEqual(moveOutMarker(8, 5, 10), { inPoint: 5, outPoint: 5 });
  assert.deepEqual(moveInMarker(3, 5, 10), { inPoint: 3, outPoint: 5 });
  assert.deepEqual(moveOutMarker(3, 5, 10), { inPoint: 3, outPoint: 5 });
});
