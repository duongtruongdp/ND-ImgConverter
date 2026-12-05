export type GifSelectionMarkers = {
  inPoint: number | null;
  outPoint: number | null;
};

export const markIn = (current: GifSelectionMarkers, nextIn: number): GifSelectionMarkers => ({
  inPoint: nextIn,
  outPoint: current.outPoint !== null && current.outPoint > nextIn ? current.outPoint : null,
});

export const markOut = (current: GifSelectionMarkers, nextOut: number): GifSelectionMarkers => ({
  inPoint: current.inPoint !== null && current.inPoint < nextOut ? current.inPoint : null,
  outPoint: nextOut,
});

export const hasValidGifSelection = (markers: GifSelectionMarkers) => markers.inPoint !== null && markers.outPoint !== null && markers.outPoint > markers.inPoint;
