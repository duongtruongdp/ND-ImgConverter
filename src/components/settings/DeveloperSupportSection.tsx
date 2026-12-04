import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Copy, ExternalLink, X } from 'lucide-react';
import { openUrl } from '@tauri-apps/plugin-opener';
import { useTranslation } from '../../i18n';
import vpbankQr from '../../../assets/distribution/donation/vpbank-qr-clean.png';
import momoQr from '../../../assets/distribution/donation/momo-qr.png';

type ProviderId = 'vpbank' | 'momo';

type Provider = {
  id: ProviderId;
  name: string;
  value: string;
  image: string;
};

type ActionError = 'copy' | 'website' | null;

const PROVIDERS: Provider[] = [
  { id: 'vpbank', name: 'VPBank', value: '155917962', image: vpbankQr },
  { id: 'momo', name: 'MoMo', value: '0934121362', image: momoQr },
];

export const DeveloperSupportSection = () => {
  const { locale, t } = useTranslation();
  const vietnamese = locale === 'vi';
  const [expanded, setExpanded] = useState(false);
  const [expandedQr, setExpandedQr] = useState<ProviderId | null>(null);
  const [copied, setCopied] = useState<ProviderId | null>(null);
  const [actionError, setActionError] = useState<ActionError>(null);
  const qrButtonRefs = useRef<Record<ProviderId, HTMLButtonElement | null>>({ vpbank: null, momo: null });

  const closeQr = (providerId: ProviderId | null = expandedQr) => {
    setExpandedQr(null);
    if (providerId) requestAnimationFrame(() => qrButtonRefs.current[providerId]?.focus());
  };

  useEffect(() => {
    if (!expandedQr) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeQr();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expandedQr]);

  const copyPaymentIdentifier = async (provider: Provider) => {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(provider.value);
      setCopied(provider.id);
      setActionError(null);
      window.setTimeout(() => setCopied((current) => current === provider.id ? null : current), 1800);
    } catch {
      setCopied(null);
      setActionError('copy');
    }
  };

  const openWebsite = async () => {
    try {
      await openUrl('https://duongtruongdp.net');
      setActionError(null);
    } catch {
      setActionError('website');
    }
  };

  const enlargedProvider = PROVIDERS.find((provider) => provider.id === expandedQr) ?? null;

  return <section className="about-section mt-6 border-t pt-5" style={{ borderColor: 'var(--theme-border)' }} aria-labelledby="developer-support-title">
    <button type="button" className="flex w-full items-center justify-between gap-3 rounded-lg py-1 text-left transition hover:theme-text-primary focus:outline-none focus:ring-2 focus:ring-blue-500" aria-expanded={expanded} aria-controls="developer-support-content" onClick={() => setExpanded((current) => current ? false : true)}>
      <span className="flex min-w-0 items-center gap-2"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/10 text-blue-500" aria-hidden="true">♥</span><span><span id="developer-support-title" className="block text-base font-semibold theme-text-primary">{t('about.developerSupport')}</span><span className="mt-0.5 block text-xs theme-text-muted">{vietnamese ? 'Ủng hộ tự nguyện cho dự án mã nguồn mở' : 'Voluntary support for this open-source project'}</span></span></span>
      <ChevronDown className="h-4 w-4 shrink-0 theme-text-muted transition-transform" style={{ transform: expanded ? 'rotate(180deg)' : undefined }} aria-hidden="true" />
    </button>

    {expanded && <div id="developer-support-content" className="mt-4 space-y-4" role="region" aria-labelledby="developer-support-title">
      <p className="text-sm leading-relaxed theme-text-secondary">{t('about.supportDescription')}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {PROVIDERS.map((provider) => <article key={provider.id} className="theme-surface-control rounded-xl border p-3">
          <div className="flex items-center gap-3">
            <button type="button" ref={(element) => { qrButtonRefs.current[provider.id] = element; }} onClick={() => setExpandedQr(provider.id)} className="group shrink-0 rounded-lg bg-white p-2 focus:outline-none focus:ring-2 focus:ring-blue-500" aria-label={`${t('about.qrEnlarge')}: ${provider.name}`}>
              <img src={provider.image} alt={`${provider.name} QR`} className="block h-[120px] w-[120px] object-contain sm:h-[128px] sm:w-[128px]" />
              <span className="sr-only">{t('about.qrEnlarge')}</span>
            </button>
            <div className="min-w-0 space-y-1 text-sm">
              <h4 className="text-sm font-semibold theme-text-primary">{provider.name}</h4>
              <p className="theme-text-secondary"><span className="theme-text-muted">{provider.id === 'vpbank' ? t('about.accountNumber') : t('about.phoneNumber')}:</span> <span className="font-mono">{provider.value}</span></p>
              <p className="theme-text-secondary"><span className="theme-text-muted">{t('about.recipient')}:</span> <span className="break-words">TRUONG NGUYEN NHAT DUONG</span></p>
              <button type="button" onClick={() => void copyPaymentIdentifier(provider)} className="theme-link inline-flex items-center gap-1.5 rounded-md py-1 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500" aria-label={`${t('about.copy')}: ${provider.name}`}>
                {copied === provider.id ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : <Copy className="h-3.5 w-3.5" aria-hidden="true" />}
                {copied === provider.id ? t('about.copied') : t('about.copy')}
              </button>
            </div>
          </div>
        </article>)}
      </div>
      {actionError === 'copy' && <p role="status" className="text-sm theme-error">{t('about.copyFailed')}</p>}
      {actionError === 'website' && <p role="status" className="text-sm theme-error">{t('about.websiteFailed')}</p>}
      <div className="space-y-1 text-sm theme-text-secondary"><p>{t('about.recipientReminder')}</p><p className="theme-text-muted">{t('about.voluntary')}</p></div>
      {enlargedProvider && <div className="rounded-xl border p-4" style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-surface-muted)' }} role="dialog" aria-label={`${t('about.qrEnlarged')}: ${enlargedProvider.name}`}>
        <div className="flex items-center justify-between gap-2"><div><p className="text-sm font-semibold theme-text-primary">{enlargedProvider.name}</p><p className="text-xs theme-text-muted">{t('about.qrEnlarged')}</p></div><button type="button" onClick={() => closeQr()} className="theme-surface-control rounded-lg border p-2 focus:outline-none focus:ring-2 focus:ring-blue-500" aria-label={t('about.qrClose')}><X className="h-4 w-4" /></button></div>
        <div className="mt-3 flex flex-col items-center gap-3 rounded-lg bg-white p-4"><img src={enlargedProvider.image} alt={`${enlargedProvider.name} QR enlarged`} className="block h-[260px] w-[260px] max-w-full object-contain" /><p className="text-sm text-slate-700">{enlargedProvider.id === 'vpbank' ? t('about.accountNumber') : t('about.phoneNumber')}: <span className="font-mono">{enlargedProvider.value}</span></p><p className="text-sm text-slate-700">{t('about.recipient')}: TRUONG NGUYEN NHAT DUONG</p><button type="button" onClick={() => void copyPaymentIdentifier(enlargedProvider)} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white focus:outline-none focus:ring-2 focus:ring-blue-500">{copied === enlargedProvider.id ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}{copied === enlargedProvider.id ? t('about.copied') : t('about.copy')}</button></div>
      </div>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3" style={{ borderColor: 'var(--theme-border)' }}><p className="text-sm theme-text-secondary"><span className="font-semibold theme-text-primary">{t('about.developer')}:</span> Trương Nguyễn Nhật Dương</p><button type="button" onClick={() => void openWebsite()} className="theme-link inline-flex items-center gap-1.5 rounded-md px-1 py-1 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-blue-500" aria-label={t('about.website')}><ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />{t('about.website')}</button></div>
    </div>}
  </section>;
};
