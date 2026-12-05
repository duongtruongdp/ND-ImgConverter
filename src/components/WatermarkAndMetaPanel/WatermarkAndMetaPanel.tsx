// src/components/WatermarkAndMetaPanel/WatermarkAndMetaPanel.tsx
import React from 'react';
import { useSettingsStore, WatermarkPosition } from '../../stores/settingsStore';
import { 
  ShieldCheck, 
  Sparkles, 
  Type, 
  Image as ImageIcon, 
  FolderOpen,
  Eye
} from 'lucide-react';
import { openNativeDialog } from '../ui/nativeDialog';
import { useTranslation, type TranslationKey } from '../../i18n';

const POSITIONS: { id: WatermarkPosition; translationKey: TranslationKey }[] = [
  { id: 'TopLeft', translationKey: 'watermark.positionTopLeft' },
  { id: 'TopCenter', translationKey: 'watermark.positionTopCenter' },
  { id: 'TopRight', translationKey: 'watermark.positionTopRight' },
  { id: 'CenterLeft', translationKey: 'watermark.positionCenterLeft' },
  { id: 'Center', translationKey: 'watermark.positionCenter' },
  { id: 'CenterRight', translationKey: 'watermark.positionCenterRight' },
  { id: 'BottomLeft', translationKey: 'watermark.positionBottomLeft' },
  { id: 'BottomCenter', translationKey: 'watermark.positionBottomCenter' },
  { id: 'BottomRight', translationKey: 'watermark.positionBottomRight' },
];

export const WatermarkAndMetaPanel: React.FC = () => {
  const { 
    stripMetadata, 
    setStripMetadata, 
    watermark, 
    setWatermark 
  } = useSettingsStore();
  const { t } = useTranslation();

  const handleSelectImage = async () => {
    try {
      const selected = await openNativeDialog({
        multiple: false,
        filters: [{ name: 'PNG / WebP Image', extensions: ['png', 'webp'] }],
      });
      if (selected && typeof selected === 'string') {
        setWatermark({ ...watermark, imagePath: selected, isText: false });
      }
    } catch (err) {
      console.error('Failed to select watermark image:', err);
    }
  };

  // Calculate the CSS position for the preview frame.
  const getPreviewAlignment = () => {
    switch (watermark.position) {
      case 'TopLeft': return 'items-start justify-start p-2';
      case 'TopCenter': return 'items-start justify-center p-2';
      case 'TopRight': return 'items-start justify-end p-2';
      case 'CenterLeft': return 'items-center justify-start p-2';
      case 'Center': return 'items-center justify-center p-2';
      case 'CenterRight': return 'items-center justify-end p-2';
      case 'BottomLeft': return 'items-end justify-start p-2';
      case 'BottomCenter': return 'items-end justify-center p-2';
      default: return 'items-end justify-end p-2'; // BottomRight
    }
  };

  return (
    <div 
      onClick={(e) => e.stopPropagation()} 
      role="dialog"
      aria-label={t('watermark.menuLabel')}
      className="theme-surface-elevated w-[380px] border rounded-2xl p-3 shadow-2xl backdrop-blur-2xl theme-text-secondary space-y-3 select-none"
    >
      {/* 1. Strip Metadata Toggle */}
      <div 
        className="flex items-center justify-between pb-2 border-b cursor-pointer"
        onClick={() => setStripMetadata(!stripMetadata)}
        title={stripMetadata ? t('watermark.stripMetadataDescription') : t('watermark.metadataPreservationNotice')}
      >
          <div className="flex items-center gap-2.5">
          <ShieldCheck className={`w-4 h-4 ${stripMetadata ? 'text-emerald-400' : 'text-zinc-500'}`} />
          <div className="text-xs font-semibold theme-text-primary">{t('watermark.stripMetadata')}</div>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setStripMetadata(!stripMetadata);
          }}
          aria-label={t('watermark.stripMetadata')}
          aria-pressed={stripMetadata}
          className={`w-9 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer ${
            stripMetadata ? 'bg-blue-600' : 'bg-zinc-700'
          }`}
        >
          <div
            className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
              stripMetadata ? 'translate-x-4' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* 2. Watermark Overlay Toggle */}
      <div 
        className="flex items-center justify-between cursor-pointer"
        onClick={() => setWatermark({ ...watermark, enabled: !watermark.enabled })}
      >
        <div className="flex items-center gap-2.5" title={t('watermark.overlayDescription')}>
          <Sparkles className={`w-4 h-4 ${watermark.enabled ? 'text-blue-400' : 'text-zinc-500'}`} />
          <div className="text-xs font-semibold theme-text-primary">{t('watermark.overlay')}</div>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setWatermark({ ...watermark, enabled: !watermark.enabled });
          }}
          aria-label={t('watermark.overlay')}
          aria-pressed={watermark.enabled}
          className={`w-9 h-5 flex items-center rounded-full p-0.5 transition-colors cursor-pointer ${
            watermark.enabled ? 'bg-blue-600' : 'bg-zinc-700'
          }`}
        >
          <div
            className={`bg-white w-4 h-4 rounded-full shadow-md transform transition-transform ${
              watermark.enabled ? 'translate-x-4' : 'translate-x-0'
            }`}
          />
        </button>
      </div>

      {/* 3. Detailed Controls + Interactive Live Preview */}
      {watermark.enabled && (
          <div className="pt-2 space-y-3 border-t animate-in fade-in zoom-in-95 duration-150">
          
          {/* Live Mini Preview Box */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[10px] uppercase font-semibold tracking-wider theme-text-muted flex items-center gap-1">
                <Eye className="w-3 h-3 text-blue-400" /> {t('watermark.preview')}
              </span>
            </div>
            <div className={`w-full h-28 bg-zinc-950 border border-zinc-700/60 rounded-xl relative flex overflow-hidden ${getPreviewAlignment()}`}>
              {/* Background Mockup Grid */}
              <div className="absolute inset-0 opacity-15 bg-[radial-gradient(#3b82f6_1px,transparent_1px)] [background-size:12px_12px] pointer-events-none" />
              
              {/* Watermark Element */}
              <div 
                style={{ 
                  opacity: watermark.opacity,
                  fontSize: `${Math.max(9, Math.round(watermark.scalePercent * 0.9))}px`
                }}
                className="z-10 font-bold text-white tracking-tight drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)] max-w-[85%] truncate select-none border border-white/20 px-1.5 py-0.5 rounded bg-black/30 backdrop-blur-xs"
              >
                {watermark.isText 
                  ? (watermark.textContent || 'Watermark') 
                  : (watermark.imagePath ? '🖼️ [Logo Asset]' : '🖼️ [No Logo]')}
              </div>
            </div>
          </div>

          {/* Mode Switch: Text vs Logo */}
          <div className="grid grid-cols-2 gap-1 p-1 theme-surface-control rounded-xl border">
            <button
              onClick={() => setWatermark({ ...watermark, isText: true })}
              className={`flex items-center justify-center gap-1.5 py-1 text-[11px] font-medium rounded-lg transition-all cursor-pointer ${
                watermark.isText ? 'bg-blue-600 text-white shadow-sm' : 'theme-text-muted hover:theme-text-primary'
              }`}
            >
              <Type className="w-3 h-3" /> {t('watermark.text')}
            </button>
            <button
              onClick={() => setWatermark({ ...watermark, isText: false })}
              className={`flex items-center justify-center gap-1.5 py-1 text-[11px] font-medium rounded-lg transition-all cursor-pointer ${
                !watermark.isText ? 'bg-blue-600 text-white shadow-sm' : 'theme-text-muted hover:theme-text-primary'
              }`}
            >
              <ImageIcon className="w-3 h-3" /> {t('watermark.logo')}
            </button>
          </div>

          {/* Input Text / File */}
          {watermark.isText ? (
            <input
              type="text"
              value={watermark.textContent}
              onChange={(e) => setWatermark({ ...watermark, textContent: e.target.value })}
                placeholder={t('watermark.textPlaceholder')}
              className="theme-surface-control w-full border rounded-xl px-2.5 py-1.5 text-xs theme-text-primary placeholder-zinc-500 outline-none focus:border-blue-500 font-sans"
            />
          ) : (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                readOnly
                value={watermark.imagePath ? watermark.imagePath.split('/').pop() : t('watermark.noLogo')}
                className="theme-surface-control flex-1 border rounded-xl px-2.5 py-1.5 text-xs theme-text-muted truncate outline-none font-mono"
              />
              <button
                onClick={handleSelectImage}
                className="theme-surface-control h-8 px-2.5 text-xs rounded-xl flex items-center gap-1 border transition cursor-pointer"
              >
                <FolderOpen className="w-3 h-3" /> {t('common.browse')}
              </button>
            </div>
          )}

          {/* Position Matrix + Sliders */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            {/* 9-Point Grid */}
            <div className="flex flex-col justify-between">
              <span className="text-[10px] uppercase font-semibold tracking-wider theme-text-muted">{t('watermark.anchor')}</span>
              <div className="grid grid-cols-3 gap-1 w-24 p-1 theme-surface-control rounded-xl border">
                {POSITIONS.map((pos) => (
                  <button
                    key={pos.id}
                    onClick={() => setWatermark({ ...watermark, position: pos.id })}
                    aria-label={t(pos.translationKey)}
                    title={t(pos.translationKey)}
                    className={`h-6 rounded-md flex items-center justify-center transition-all cursor-pointer ${
                      watermark.position === pos.id
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'theme-option theme-text-muted hover:theme-text-primary'
                    }`}
                  >
                    <span aria-hidden="true" className={`h-2 w-2 rounded-full border ${watermark.position === pos.id ? 'border-white bg-white' : 'border-current'}`} />
                  </button>
                ))}
              </div>
            </div>

            {/* Scale & Opacity */}
            <div className="space-y-2">
              <div>
                <div className="flex justify-between text-[10px] theme-text-muted mb-0.5 font-medium">
                  <span>{t('watermark.scale')}</span>
                  <span className="text-blue-400 font-mono">{watermark.scalePercent}%</span>
                </div>
                <input
                  type="range"
                  min="5"
                  max="35"
                  value={watermark.scalePercent}
                  onChange={(e) => setWatermark({ ...watermark, scalePercent: Number(e.target.value) })}
                  style={{ '--slider-progress': `${((watermark.scalePercent - 5) / 30) * 100}%` } as React.CSSProperties}
                  className="app-shared-slider w-full"
                />
              </div>

              <div>
                <div className="flex justify-between text-[10px] theme-text-muted mb-0.5 font-medium">
                  <span>{t('watermark.opacity')}</span>
                  <span className="text-blue-400 font-mono">{Math.round(watermark.opacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min="0.1"
                  max="1.0"
                  step="0.05"
                  value={watermark.opacity}
                  onChange={(e) => setWatermark({ ...watermark, opacity: Number(e.target.value) })}
                  style={{ '--slider-progress': `${((watermark.opacity - 0.1) / 0.9) * 100}%` } as React.CSSProperties}
                  className="app-shared-slider w-full"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
