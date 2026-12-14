'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface LegalPageShellProps {
  titleEn: string;
  titleTr: string;
  subtitleEn: string;
  subtitleTr: string;
  activePath: '/terms' | '/privacy' | '/refunds';
  children: React.ReactNode;
}

export default function LegalPageShell({
  titleEn,
  titleTr,
  subtitleEn,
  subtitleTr,
  activePath,
  children,
}: LegalPageShellProps) {
  const { language, setLanguage } = useLanguage();
  const isTr = language === 'tr';

  return (
    <div className="min-h-screen bg-[#060913] text-slate-200">
      <header className="border-b border-slate-800/80 bg-[#060913]/90 backdrop-blur sticky top-0 z-20">
        <div className="max-w-4xl mx-auto px-4 py-3.5 flex items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-300 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{isTr ? 'MarketPulse\'a Dön' : 'Back to MarketPulse'}</span>
          </Link>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLanguage(isTr ? 'en' : 'tr')}
              className="px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-900 border border-slate-700 text-slate-300 hover:text-white cursor-pointer"
            >
              {isTr ? 'EN' : 'TR'}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-8 sm:py-12 space-y-8">
        <div className="space-y-2 border-b border-slate-800 pb-6">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-400">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>MarketPulse Legal</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-white">
            {isTr ? titleTr : titleEn}
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            {isTr ? subtitleTr : subtitleEn}
          </p>
          <p className="text-[11px] font-mono text-slate-500">
            {isTr ? 'Son Güncelleme: 14 Aralık 2026' : 'Last Updated: December 14, 2026'}
          </p>
        </div>

        <article className="space-y-6 text-sm text-slate-300 leading-relaxed">
          {children}
        </article>

        <footer className="pt-6 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-4">
            <Link
              href="/terms"
              className={activePath === '/terms' ? 'text-white font-semibold' : 'hover:text-slate-300'}
            >
              {isTr ? 'Kullanım Koşulları' : 'Terms of Service'}
            </Link>
            <Link
              href="/privacy"
              className={activePath === '/privacy' ? 'text-white font-semibold' : 'hover:text-slate-300'}
            >
              {isTr ? 'Gizlilik Politikası' : 'Privacy Policy'}
            </Link>
            <Link
              href="/refunds"
              className={activePath === '/refunds' ? 'text-white font-semibold' : 'hover:text-slate-300'}
            >
              {isTr ? 'İade ve İptal Politikası' : 'Refund Policy'}
            </Link>
          </div>
          <span>© 2026 MarketPulse. All rights reserved.</span>
        </footer>
      </main>
    </div>
  );
}
