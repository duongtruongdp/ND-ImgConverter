export const GIF_QUALITY_MIN = 0;
export const GIF_QUALITY_MAX = 100;
export const GIF_PALETTE_MIN = 16;
export const GIF_PALETTE_MAX = 256;

export const clampGifQuality = (value: number) => Math.max(GIF_QUALITY_MIN, Math.min(GIF_QUALITY_MAX, Math.round(Number.isFinite(value) ? value : GIF_QUALITY_MIN)));

export const gifPaletteColorsForQuality = (quality: number) => {
  const normalized = clampGifQuality(quality);
  return Math.max(GIF_PALETTE_MIN, Math.min(GIF_PALETTE_MAX, Math.round(GIF_PALETTE_MIN * (2 ** (normalized / 25)))));
};

export const gifQualityForPaletteColors = (paletteColors: number, fallbackQuality = 80) => {
  const normalized = Math.max(GIF_PALETTE_MIN, Math.min(GIF_PALETTE_MAX, Math.round(Number.isFinite(paletteColors) ? paletteColors : gifPaletteColorsForQuality(fallbackQuality))));
  return clampGifQuality(Math.ceil(25 * Math.log2(normalized / GIF_PALETTE_MIN) - 1e-9));
};
