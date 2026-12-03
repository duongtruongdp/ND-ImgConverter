export type SourceImportStatus = 'loading' | 'ready' | 'error';

export type VideoSource = {
  id: string;
  path: string;
  name: string;
  status: SourceImportStatus;
  error?: string;
  duration: number;
  width: number;
  height: number;
  codec: string;
  fps?: number;
  frameRateMode?: string;
  inPoint: number;
  outPoint: number;
};

export type SourceSegment = {
  source: VideoSource;
  start: number;
  end: number;
};

export type CrossSourceSlice = {
  sourceId: string;
  sourcePath: string;
  sourceName: string;
  inPoint: number;
  outPoint: number;
};

export const buildSourceSegments = (sources: VideoSource[]): SourceSegment[] => {
  let offset = 0;
  return sources.map((source) => {
    const duration = Math.max(0, Number(source.duration) || 0);
    const segment = { source, start: offset, end: offset + duration };
    offset = segment.end;
    return segment;
  });
};

export const totalSourceDuration = (sources: VideoSource[]) => {
  const segments = buildSourceSegments(sources);
  return segments.length ? segments[segments.length - 1].end : 0;
};

export const sourceAtGlobalTime = (segments: SourceSegment[], time: number): SourceSegment | null => {
  if (!segments.length) return null;
  const position = Math.max(0, time);
  return segments.find((segment, index) => position < segment.end || index === segments.length - 1) ?? segments[segments.length - 1];
};

export const globalToLocalTime = (segments: SourceSegment[], time: number) => {
  const segment = sourceAtGlobalTime(segments, time);
  if (!segment) return null;
  return { sourceId: segment.source.id, localTime: Math.max(0, Math.min(segment.source.duration, time - segment.start)) };
};

export const localToGlobalTime = (segments: SourceSegment[], sourceId: string, localTime: number) => {
  const segment = segments.find((candidate) => candidate.source.id === sourceId);
  if (!segment) return null;
  return segment.start + Math.max(0, Math.min(segment.source.duration, localTime));
};

export const nextSourceId = (segments: SourceSegment[], sourceId: string, direction: -1 | 1) => {
  const index = segments.findIndex((segment) => segment.source.id === sourceId);
  const next = index < 0 ? -1 : index + direction;
  return next >= 0 && next < segments.length ? segments[next].source.id : null;
};

export const resolveCrossSourceSelection = (
  segments: SourceSegment[],
  selectionStart: number,
  selectionEnd: number,
): CrossSourceSlice[] => {
  const start = Math.max(0, Math.min(selectionStart, selectionEnd));
  const end = Math.max(start, Math.max(selectionStart, selectionEnd));
  if (end - start <= 0.000001) return [];

  return segments.flatMap((segment) => {
    const overlapStart = Math.max(start, segment.start);
    const overlapEnd = Math.min(end, segment.end);
    if (overlapEnd - overlapStart <= 0.000001) return [];
    return [{
      sourceId: segment.source.id,
      sourcePath: segment.source.path,
      sourceName: segment.source.name,
      inPoint: Math.max(0, overlapStart - segment.start),
      outPoint: Math.min(segment.source.duration, overlapEnd - segment.start),
    }];
  });
};

export const parseAspectRatio = (value: string) => {
  const parts = value.split(':').map(Number);
  if (parts.length !== 2 || parts.some((part) => !Number.isFinite(part) || part <= 0)) return null;
  return parts[0] / parts[1];
};

export const canvasDimensions = (
  width: number,
  aspectRatio: string,
  firstSourceWidth: number,
  firstSourceHeight: number,
  customAspectRatio?: string,
) => {
  const ratio = aspectRatio === 'first-source'
    ? firstSourceWidth > 0 && firstSourceHeight > 0 ? firstSourceWidth / firstSourceHeight : null
    : parseAspectRatio(aspectRatio === 'custom' ? customAspectRatio ?? '' : aspectRatio);
  if (!ratio) return null;
  const safeWidth = Math.max(16, Math.min(4096, Math.round(width || firstSourceWidth || 640)));
  const safeHeight = Math.max(16, Math.min(4096, Math.round(safeWidth / ratio)));
  return { width: safeWidth, height: safeHeight, ratio };
};
