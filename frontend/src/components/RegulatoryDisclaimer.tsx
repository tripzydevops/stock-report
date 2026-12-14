'use client';

import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface RegulatoryDisclaimerProps {
  variant?: 'compact' | 'full';
  context?: 'general' | 'signals' | 'ai';
  className?: string;
}

export default function RegulatoryDisclaimer({
  variant = 'compact',
  context = 'general',
  className = '',
}: RegulatoryDisclaimerProps) {
  const { language } = useLanguage();
  const isTr = language === 'tr';

  if (variant === 'compact') {
    const text =
      context === 'ai'
        ? isTr
          ? 'Yasal Uyarı (SPK): AI Copilot yanıtları algoritmik karar destek ve eğitim amaçlıdır; kişiselleştirilmiş yatırım danışmanlığı veya al/sat tavsiyesi değildir.'
          : 'Regulatory Notice: AI Copilot outputs are algorithmic decision-support for educational research only — not personalized investment advice (SEC / FCA / SPK).'
        : context === 'signals'
          ? isTr
            ? 'Yasal Uyarı (SPK): Sinyaller ve skorlar otomatik kantitatif tarama çıktılarıdır; yatırım tavsiyesi niteliği taşımaz. Geçmiş performans geleceği garanti etmez.'
            : 'Regulatory Notice: Signals and scores are automated quantitative scans for self-directed research — not investment advice. Past performance does not guarantee future results.'
          : isTr
            ? 'Yasal Uyarı: MarketPulse bir yatırım danışmanı veya aracı kurum değildir (SPK / SEC / FCA). Tüm taramalar, sinyaller, risk metrikleri ve AI analizleri yalnızca bilgi ve karar destek amaçlıdır; yatırım tavsiyesi değildir.'
            : 'Regulatory Notice: MarketPulse is a quantitative screening, portfolio risk analytics, and educational research tool — not a registered investment adviser or broker-dealer (SEC / FCA / ESMA / SPK). Nothing here is personalized investment advice.';

    return (
      <div
        role="note"
        aria-label={isTr ? 'Yasal Uyarı' : 'Regulatory Disclaimer'}
        className={`flex items-start gap-2 text-[10px] sm:text-[11px] leading-relaxed text-slate-500 dark:text-slate-400 border-t border-slate-200/70 dark:border-slate-800/80 pt-2.5 ${className}`}
      >
        <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-400 dark:text-slate-500" />
        <span>{text}</span>
      </div>
    );
  }

  return (
    <section
      role="note"
      aria-label={isTr ? 'Yasal Uyarı ve Düzenleyici Bilgilendirme' : 'Regulatory Disclosure & Risk Notice'}
      className={`rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70 p-4 sm:p-5 space-y-2.5 text-xs text-slate-600 dark:text-slate-400 leading-relaxed ${className}`}
    >
      <div className="flex items-center gap-2 text-slate-800 dark:text-slate-200 font-bold text-xs uppercase tracking-wider">
        <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
        <span>
          {isTr
            ? 'Yasal Uyarı, SPK & Uluslararası Düzenleyici Bilgilendirme'
            : 'Regulatory Disclosure, Non-Advisory & Risk Notice'}
        </span>
      </div>

      {isTr ? (
        <div className="space-y-1.5 text-[11px] sm:text-xs">
          <p>
            <strong>SPK Yasal Uyarısı:</strong> Burada yer alan yatırım bilgi, yorum, kantitatif tarama, skor, sinyal ve yapay zeka
            çıktıları <strong>yatırım danışmanlığı kapsamında değildir</strong>. Yatırım danışmanlığı hizmeti; aracı kurumlar,
            portföy yönetim şirketleri ve mevduat kabul etmeyen bankalar ile müşteri arasında imzalanacak yatırım danışmanlığı
            sözleşmesi çerçevesinde sunulmaktadır.
          </p>
          <p>
            <strong>Platformun Niteliği:</strong> MarketPulse; SPK, SEC, FCA veya ESMA nezdinde yetkili bir yatırım danışmanı,
            portföy yöneticisi veya aracı kurum değildir. Kendi kendine karar veren yatırımcılar için veri görselleştirme,
            kantitatif tarama, portföy risk analitiği ve eğitim amaçlı karar destek yazılımıdır.
          </p>
          <p>
            <strong>Veri &amp; Geçmiş Performans:</strong> Geçmiş backtest sonuçları, gerçekleşen sinyal istatistikleri ve değerleme
            projeksiyonları gelecekteki getirilerin garantisi değildir. Piyasa verileri gecikmeli veya gün sonu (EOD) olabilir;
            alım-satım kararlarınızdan yalnızca kendiniz sorumlusunuz.
          </p>
        </div>
      ) : (
        <div className="space-y-1.5 text-[11px] sm:text-xs">
          <p>
            <strong>Non-Advisory Disclosure (SEC / FCA / ESMA / SPK):</strong> MarketPulse is an independent quantitative screening,
            portfolio risk analytics, and educational decision-support software platform. MarketPulse is <strong>not</strong> a
            registered investment adviser, broker-dealer, fiduciary, or financial planner in the United States, United Kingdom,
            European Union, Turkey (SPK), or any other jurisdiction.
          </p>
          <p>
            <strong>No Personalized Advice or Solicitation:</strong> All trade signals, composite scores, valuation gauges,
            fair-value estimators, and AI Copilot outputs are generated automatically from mathematical rules and market data for
            informational and educational purposes only. Nothing on this platform constitutes a personalized recommendation or
            solicitation to buy, sell, or hold any security.
          </p>
          <p>
            <strong>Market Data &amp; Risk:</strong> Investing involves risk of principal loss. Historical backtests and past signal
            statistics do not guarantee future performance. Market prices and fundamentals may be delayed or end-of-day (EOD).
            Always verify data independently and consult a licensed financial professional before making investment decisions.
          </p>
        </div>
      )}
    </section>
  );
}
