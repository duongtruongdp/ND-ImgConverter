export interface TimelineRange {
  start: number;
  end: number;
}

export type TimelineTick = {
  value: number;
  major: boolean;
  edge?: 'start' | 'end';
  withMilliseconds?: boolean;
};

const niceTimelineSteps = (fps?: number) => {
  const frame = frameStep(fps);
  return [...new Set([
    frame,
    frame * 2,
    frame * 5,
    frame * 10,
    frame * 15,
    frame * 30,
    1,
    2,
    5,
    10,
    15,
    30,
    60,
    120,
    300,
    600,
    900,
    1800,
    3600,
  ].filter((step) => Number.isFinite(step) && step > 0))].sort((a, b) => a - b);
};

/** Build one measured, collision-resistant ruler with unlabeled minor ticks. */
export const buildTimelineTicks = (range: TimelineRange, viewportWidth: number, fps?: number): TimelineTick[] => {
  const start = Math.max(0, range.start);
  const end = Math.max(start, range.end);
  const span = Math.max(0.001, end - start);
  const width = Math.max(320, viewportWidth || 960);
  const maxMajorIntervals = Math.max(3, Math.min(12, Math.floor(width / 92)));
  const steps = niceTimelineSteps(fps);
  const majorStep = steps.find((step) => span / step <= maxMajorIntervals) ?? steps[steps.length - 1] ?? span;
  const minorStep = majorStep / (majorStep <= frameStep(fps) * 2 ? 2 : 4);
  const epsilon = Math.max(1e-6, minorStep / 1000);
  const majorValues: number[] = [start];
  for (let value = Math.ceil((start + epsilon) / majorStep) * majorStep; value < end - epsilon; value += majorStep) {
    majorValues.push(Number(value.toFixed(6)));
  }
  if (end > start + epsilon) majorValues.push(end);
  const ticks: TimelineTick[] = [];
  const firstMinor = Math.floor(start / minorStep) * minorStep;
  for (let value = firstMinor; value <= end + epsilon; value += minorStep) {
    const safeValue = Math.max(start, Math.min(end, Number(value.toFixed(6))));
    const majorIndex = majorValues.findIndex((major) => Math.abs(major - safeValue) <= epsilon * 2);
    const existing = ticks.find((tick) => Math.abs(tick.value - safeValue) <= epsilon * 2);
    if (existing) {
      existing.major = true;
      existing.withMilliseconds = majorStep < 1;
      continue;
    }
    ticks.push({
      value: safeValue,
      major: majorIndex >= 0,
      edge: majorIndex === 0 ? 'start' : majorIndex === majorValues.length - 1 ? 'end' : undefined,
      withMilliseconds: majorIndex >= 0 && majorStep < 1,
    });
    if (ticks.length > 160) break;
  }
  for (const [index, value] of majorValues.entries()) {
    if (!ticks.some((tick) => Math.abs(tick.value - value) <= epsilon * 2)) ticks.push({ value, major: true, withMilliseconds: majorStep < 1, edge: index === 0 ? 'start' : index === majorValues.length - 1 ? 'end' : undefined });
  }
  return ticks.sort((a, b) => a.value - b.value);
};

export const clampTime = (value: number, duration: number) =>
  Math.max(0, Math.min(Math.max(0, duration), Number.isFinite(value) ? value : 0));

export const normalizeRange = (range: TimelineRange, duration: number): TimelineRange => {
  const end = Math.max(0, duration);
  const start = clampTime(Math.min(range.start, range.end), end);
  return { start, end: clampTime(Math.max(range.start, range.end), end) };
};

export const fitTimeline = (duration: number): TimelineRange => ({ start: 0, end: Math.max(0, duration) });

/** Preserve the current zoom span when media duration changes, clamping only when needed. */
export const clampVisibleRange = (range: TimelineRange, duration: number): TimelineRange => {
  const safeDuration = Math.max(0, duration);
  if (safeDuration === 0) return fitTimeline(0);
  if (range.end <= range.start) return fitTimeline(safeDuration);
  const span = Math.min(safeDuration, Math.max(0.001, range.end - range.start));
  const start = Math.max(0, Math.min(safeDuration - span, range.start));
  return { start, end: start + span };
};

/** Zoom the visible timeline around an anchor while keeping that timestamp stable. */
export const zoomTimeline = (
  range: TimelineRange,
  duration: number,
  factor: number,
  anchor = (range.start + range.end) / 2,
): TimelineRange => {
  const sourceDuration = Math.max(0, duration);
  if (sourceDuration === 0 || !Number.isFinite(factor) || factor <= 0) return fitTimeline(sourceDuration);

  const currentDuration = Math.max(0.001, range.end - range.start);
  const nextDuration = Math.max(0.001, Math.min(sourceDuration, currentDuration / factor));
  const safeAnchor = clampTime(anchor, sourceDuration);
  const anchorRatio = currentDuration === 0 ? 0.5 : (safeAnchor - range.start) / currentDuration;
  let start = safeAnchor - nextDuration * anchorRatio;
  start = Math.max(0, Math.min(sourceDuration - nextDuration, start));
  return { start, end: start + nextDuration };
};

/** Pan a visible range by pixels while preserving its duration and source boundaries. */
export const panTimeline = (
  range: TimelineRange,
  duration: number,
  deltaPixels: number,
  viewportWidth: number,
): TimelineRange => {
  const sourceDuration = Math.max(0, duration);
  if (sourceDuration === 0) return fitTimeline(sourceDuration);
  const span = Math.max(0.001, Math.min(sourceDuration, range.end - range.start));
  const seconds = (deltaPixels / Math.max(1, viewportWidth)) * span;
  const start = Math.max(0, Math.min(sourceDuration - span, range.start + seconds));
  return { start, end: start + span };
};

export const timeFromPointer = (
  clientX: number,
  rect: Pick<DOMRect, 'left' | 'width'>,
  range: TimelineRange,
  duration: number,
) => {
  if (rect.width <= 0) return clampTime(range.start, duration);
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  return clampTime(range.start + ratio * (range.end - range.start), duration);
};

export const percentForTime = (value: number, range: TimelineRange) => {
  const span = Math.max(0.001, range.end - range.start);
  return Math.max(0, Math.min(100, ((value - range.start) / span) * 100));
};

export const frameStep = (fps?: number) => (fps && Number.isFinite(fps) && fps > 0 ? 1 / fps : 1 / 30);

export const snapToFrame = (value: number, fps: number | undefined, duration: number) => {
  const step = frameStep(fps);
  return clampTime(Math.round(value / step) * step, duration);
};

export const isValidSelection = (inPoint: number, outPoint: number, duration: number) =>
  Number.isFinite(inPoint) && Number.isFinite(outPoint) && inPoint >= 0 && outPoint <= duration && outPoint > inPoint;

/** Marker edits may temporarily collapse the selection; queue validation remains strict. */
export const moveInMarker = (value: number, outPoint: number, duration: number) => {
  const next = clampTime(value, duration);
  return { inPoint: next, outPoint: Math.max(next, clampTime(outPoint, duration)) };
};

export const moveOutMarker = (inPoint: number, value: number, duration: number) => {
  const next = clampTime(value, duration);
  return { inPoint: Math.min(clampTime(inPoint, duration), next), outPoint: next };
};
