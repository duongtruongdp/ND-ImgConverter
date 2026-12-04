import React, { useMemo } from 'react';
import { TrendingDown, Gauge, Sparkles } from 'lucide-react';
import { useFileStore } from '../../stores/fileStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { useTranslation } from '../../i18n';

const formatBytes = (bytes?: number) => {
  if (!bytes || bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
};

export const QualityAnalyzerPill: React.FC<{ variant?: 'pill' | 'panel' }> = ({ variant = 'pill' }) => {
  const { files = [] } = useFileStore();
  const settings = useSettingsStore();
  const { t } = useTranslation();

  const currentFormat = settings?.format || 'webp';
  const currentQuality = typeof settings?.quality === 'number' ? settings.quality : 85;

  const totalOriginalBytes = useMemo(() => {
    if (!Array.isArray(files)) return 0;
    return files.reduce((acc, f) => acc + (f?.size || 0), 0);
  }, [files]);

  const analysis = useMemo(() => {
    if (files.length === 0) {
      return { estBytes: 0, savings: 0, tier: 'Web Balanced', color: 'text-blue-400' };
    }

    const q = Math.max(1, Math.min(100, currentQuality));
    
    // Calculate the total number of actual pixels
    let totalEstimatedBytes = 0;

    files.forEach((f) => {
      const w = f.width || 4000;
      const h = f.height || 3000;
      const pixels = w * h;

      let bpp = 0.5;
      if (currentFormat === 'webp') {
        bpp = 0.03 + Math.pow(q / 100, 2.4) * 0.45;
      } else if (currentFormat === 'avif') {
        bpp = 0.02 + Math.pow(q / 100, 2.6) * 0.35;
      } else if (currentFormat === 'jpeg') {
        bpp = 0.05 + Math.pow(q / 100, 2.2) * 0.65;
      } else if (currentFormat === 'png') {
        bpp = 1.5;
      }

      totalEstimatedBytes += Math.round((pixels * bpp) / 8);
    });

    const savings = totalOriginalBytes > 0 
      ? Math.max(0, Math.round(((totalOriginalBytes - totalEstimatedBytes) / totalOriginalBytes) * 100))
      : 0;

    let tier = 'Web Balanced';
    let color = 'text-blue-400';

    if (q >= 92) {
      tier = 'Studio / Master Quality';
      color = 'text-emerald-400';
    } else if (q >= 80) {
      tier = 'High Fidelity';
      color = 'text-cyan-400';
    } else if (q >= 65) {
      tier = 'Web & Social Balanced';
      color = 'text-blue-400';
    } else {
      tier = 'High Compression';
      color = 'text-amber-400';
    }

    return { estBytes: totalEstimatedBytes, savings, tier, color };
  }, [files, totalOriginalBytes, currentFormat, currentQuality]);

  if (!['webp', 'jpeg', 'avif'].includes(currentFormat)) {
    return null;
  }

  if (variant === 'panel') {
    return <section className="theme-surface-muted rounded-xl border p-3" aria-labelledby="quality-analyzer-title">
      <div className="flex items-center justify-between gap-2"><h3 id="quality-analyzer-title" className="flex items-center gap-1.5 text-sm font-semibold theme-text-primary"><Gauge className="h-4 w-4 text-blue-400" /> {t('converter.qualityAnalyzer')}</h3><span className={`text-xs font-medium ${analysis.color}`}>{analysis.tier}</span></div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-xs"><div><p className="theme-text-muted">{t('converter.originalSize')}</p><p className="mt-1 font-mono theme-text-primary">{formatBytes(totalOriginalBytes)}</p></div><div><p className="theme-text-muted">{t('converter.estimatedOutput')}</p><p className="mt-1 font-mono text-emerald-500">~{formatBytes(analysis.estBytes)}</p></div><div><p className="theme-text-muted">{t('converter.estimatedSavings')}</p><p className="mt-1 font-mono text-emerald-500">-{analysis.savings}%</p></div></div>
      <p className="mt-2 text-[11px] theme-text-muted">{t('converter.estimatesOnly')}</p>
    </section>;
  }

  return (
    <div className="theme-surface-control h-8 px-3 rounded-xl border flex items-center gap-2.5 shadow-sm group relative">
      <div className="flex items-center gap-2">
        <Gauge className="w-3.5 h-3.5 text-zinc-500" />
        <span className="text-xs theme-text-secondary font-medium">{t('converter.quality')}</span>
        <input
          type="range"
          min="1"
          max="100"
          value={currentQuality}
          onChange={(e) => settings?.setQuality && settings.setQuality(Number(e.target.value))}
          style={{ background: `linear-gradient(to right, #3b82f6 0 ${currentQuality}%, var(--theme-border-strong) ${currentQuality}% 100%)` }}
          className="app-quality-slider w-16 cursor-pointer h-1.5 rounded-lg"
        />
        <span className="text-xs font-mono font-semibold theme-text-primary w-7 text-right">
          {currentQuality}%
        </span>
      </div>

      {files.length > 0 && (
        <div className="hidden lg:flex items-center gap-2 pl-2.5 border-l theme-divider text-[11px]">
          <div className="flex items-center gap-1 text-emerald-400 font-medium">
            <TrendingDown className="w-3 h-3" />
            <span className="font-mono">~{formatBytes(analysis.estBytes)}</span>
          </div>

          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-md bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            -{analysis.savings}%
          </span>
        </div>
      )}

      {/* Floating Analyzer Card */}
      <div className="theme-surface-elevated absolute bottom-11 left-0 w-72 border rounded-2xl p-3.5 shadow-2xl backdrop-blur-2xl opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all pointer-events-none z-50">
        <div className="flex items-center justify-between pb-2 mb-2.5 border-b border-zinc-800">
          <span className="text-[11px] font-semibold theme-text-secondary uppercase tracking-wider flex items-center gap-1.5">
            <Sparkles className="w-3 h-3 text-blue-400" /> {t('converter.qualityAnalyzer')}
          </span>
          <span className={`text-[10px] font-medium font-mono ${analysis.color}`}>
            {analysis.tier}
          </span>
        </div>

        <div className="space-y-2 text-xs">
          <div className="flex justify-between theme-text-secondary">
            <span>{t('converter.originalSize')}:</span>
            <span className="font-mono theme-text-primary">{formatBytes(totalOriginalBytes)}</span>
          </div>
          <div className="flex justify-between theme-text-secondary">
            <span>{t('converter.estimatedOutput')}:</span>
            <span className="font-mono text-emerald-400 font-medium">
              ~{formatBytes(analysis.estBytes)}
            </span>
          </div>
          <div className="flex justify-between theme-text-secondary">
            <span>{t('converter.estimatedSavings')}:</span>
            <span className="font-mono text-emerald-400 font-medium">
              {analysis.savings}% {t('converter.reduction')}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
