export type GifRenderMode = 'single' | 'cross-source';
export type GifCanvasScaling = 'fit' | 'fill' | 'stretch';

export type GifQueueSegment = {
  sourceId: string;
  sourcePath: string;
  sourceName: string;
  inPoint: number;
  outPoint: number;
};

export type GifCanvasSnapshot = {
  aspectRatio: string;
  customAspectRatio?: string;
  width: number;
  height: number;
  scalingMode: GifCanvasScaling;
  paddingColor: string;
};
