'use client';

import React, { useState, useEffect, useRef } from 'react';
import { PortfolioItem, ExecutedOrder } from '../lib/supabaseClient';
import { useLanguage } from '../context/LanguageContext';
import { useModalFocusTrap } from '../hooks/useModalFocusTrap';

interface TradeHoldingModalProps {
  isOpen: boolean;
  holding: PortfolioItem | null;
  recentOrders?: ExecutedOrder[];
  onClose: () => void;
  onBuyMore: (symbol: string, additionalShares: number, buyPrice: number, tradeDate?: string) => Promise<void> | void;
  onSell: (
    symbol: string, 
    sharesToSell: number, 
    sellPrice: number, 
    tradeDate?: string, 
    specificEntryPrice?: number,
    reduceCostBasis?: boolean
  ) => Promise<void> | void;
  initialTab?: 'BUY' | 'SELL';
  pendingSellShares?: number;
}

export default function TradeHoldingModal({
  isOpen,
  holding,
  recentOrders = [],
  onClose,
  onBuyMore,
  onSell,
  initialTab = 'BUY',
  pendingSellShares = 0,
}: TradeHoldingModalProps) {
  const { t, language } = useLanguage();
  const [tab, setTab] = useState<'BUY' | 'SELL'>(initialTab);
  const [sharesStr, setSharesStr] = useState<string>('0');
  const [priceStr, setPriceStr] = useState<string>('0');
  const [tradeDate, setTradeDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [useTrancheMatch, setUseTrancheMatch] = useState<boolean>(true);
  const [selectedTranchePrice, setSelectedTranchePrice] = useState<number | null>(null);
  const [reduceCostBasis, setReduceCostBasis] = useState<boolean>(true);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useModalFocusTrap({
    isOpen: Boolean(isOpen && holding),
    containerRef: modalRef,
    initialFocusRef: closeBtnRef,
    onClose,
  });

  useEffect(() => {
    if (holding) {
      const activeTab = initialTab || tab;
      setTab(activeTab);
      const reserved = Math.max(0, Number(pendingSellShares) || 0);
      const avail = Math.max(0, Number((holding.shares - reserved).toFixed(8)));
      const defaultShares = activeTab === 'BUY'
        ? Math.round(holding.shares * 0.25) || 10
        : avail;
      setSharesStr(String(defaultShares));
      setPriceStr(String(holding.currentPrice || holding.entryPrice));
      setTradeDate(new Date().toISOString().slice(0, 10));
      setErrorMsg(null);
      setSelectedTranchePrice(null);
    }
  }, [holding, initialTab, pendingSellShares]);

  if (!isOpen || !holding) return null;

  const currencySymbol = holding.currency === 'USD' ? '$' : '₺';
  const sharesInput = parseFloat(sharesStr) || 0;
  const priceInput = parseFloat(priceStr) || 0;
  const reservedSellShares = Math.max(0, Number(pendingSellShares) || 0);
  const availableSellShares = Math.max(0, Number((holding.shares - reservedSellShares).toFixed(8)));

  // Math for Buy More (Weighted Average)
  const buyAdditionalShares = sharesInput;
  const buyExecPrice = priceInput;
  const newTotalShares = holding.shares + buyAdditionalShares;
  const currentTotalCost = holding.shares * holding.entryPrice;
  const additionalCost = buyAdditionalShares * buyExecPrice;
  const newBlendedCost = newTotalShares > 0 ? (currentTotalCost + additionalCost) / newTotalShares : holding.entryPrice;
  const costDiff = newBlendedCost - holding.entryPrice;

  // Math for Sell (Realized P&L & Remaining Shares against available non-reserved shares)
  const sellShares = Math.min(sharesInput, availableSellShares);
  const sellExecPrice = priceInput;
  const remainingShares = Math.max(0, availableSellShares - sellShares);
  const isOversellRequested = tab === 'SELL' && sharesInput > availableSellShares + 1e-9;

  // Tranche / Lot Matching Logic
  const cleanHoldingSym = holding.symbol.replace('.IS', '').trim().toUpperCase();
  const priorBuys = (recentOrders || []).filter((o: ExecutedOrder) =>
    o.side === 'BUY' &&
    o.symbol?.replace('.IS', '').trim().toUpperCase() === cleanHoldingSym
  );
  const exactMatchingBuy = priorBuys.find((b: ExecutedOrder) => Math.abs(Number(b.quantity) - sellShares) < 0.01);

  let effectiveCostBasis = holding.entryPrice;
  if (selectedTranchePrice !== null) {
    effectiveCostBasis = selectedTranchePrice;
  } else if (useTrancheMatch && exactMatchingBuy) {
    effectiveCostBasis = Number(exactMatchingBuy.price);
  }

  const realizedPnl = (sellExecPrice - effectiveCostBasis) * sellShares;
  const realizedPnlPct = effectiveCostBasis > 0 ? ((sellExecPrice - effectiveCostBasis) / effectiveCostBasis) * 100 : 0;
  const isFullExit = availableSellShares > 0 && sellShares >= availableSellShares;

  const handleQuickPercent = (pct: number) => {
    if (availableSellShares <= 0) {
      setSharesStr('0');
      return;
    }
    const qty = Math.min(availableSellShares, Math.max(1, Math.round((availableSellShares * pct) / 100)));
    setSharesStr(String(qty));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (tab === 'BUY') {
      if (buyAdditionalShares <= 0 || buyExecPrice <= 0) {
        setErrorMsg(language === 'tr' ? 'Lütfen pozitif bir hisse adedi ve alış fiyatı girin.' : 'Please specify a positive number of shares and purchase price.');
        return;
      }
      setIsSubmitting(true);
      try {
        await onBuyMore(holding.symbol, buyAdditionalShares, buyExecPrice, tradeDate);
        onClose();
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : (language === 'tr' ? 'Alım işlemi sırasında hata oluştu.' : 'Failed to record purchase.'));
      } finally {
        setIsSubmitting(false);
      }
    } else {
      if (sharesInput <= 0 || sellExecPrice <= 0) {
        setErrorMsg(language === 'tr' ? 'Lütfen geçerli bir satış adedi ve fiyatı girin.' : 'Please specify a valid number of shares to sell and sell price.');
        return;
      }
      const passedEntryPrice = effectiveCostBasis !== holding.entryPrice ? effectiveCostBasis : undefined;
      setIsSubmitting(true);
      try {
        await onSell(holding.symbol, sharesInput, sellExecPrice, tradeDate, passedEntryPrice, reduceCostBasis);
        onClose();
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : (language === 'tr' ? 'Satış işlemi sırasında hata oluştu.' : 'Failed to record sale.'));
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  return (
    <div
      ref={modalRef}
      data-testid="trade-holding-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="trade-modal-title"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
    >
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose}></div>

      {/* Modal / Mobile Bottom Sheet Card */}
      <div className="relative bg-white dark:bg-gray-800 rounded-t-3xl sm:rounded-3xl shadow-2xl w-full max-w-lg border-t sm:border border-gray-200 dark:border-gray-700 flex flex-col max-h-[92dvh] z-10 overflow-hidden sm:my-auto animate-in fade-in zoom-in-95 duration-150">
        <div className="w-10 h-1 rounded-full bg-gray-300 dark:bg-gray-600 mx-auto mt-2.5 sm:hidden shrink-0" />
        {/* Fixed Header */}
        <div className="flex justify-between items-center px-5 py-4 border-b border-gray-100 dark:border-gray-700 shrink-0">
          <div>
            <div className="flex items-center space-x-2">
              <h2 id="trade-modal-title" className="text-lg sm:text-xl font-black text-gray-900 dark:text-white">
                {holding.symbol}
              </h2>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                {holding.market}
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-gray-500 mt-0.5">
              {language === 'tr' ? 'Mevcut Pozisyon:' : 'Holding:'} <span className="font-bold text-gray-900 dark:text-white">{holding.shares.toLocaleString()} {t.common.shares}</span> @ {currencySymbol}{holding.entryPrice.toFixed(2)} ({language === 'tr' ? 'Piyasa:' : 'Mkt:'} {currencySymbol}{holding.currentPrice.toFixed(2)})
            </p>
          </div>
          <button 
            ref={closeBtnRef}
            type="button" 
            onClick={onClose}
            aria-label={language === 'tr' ? 'Kapat' : 'Close'}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M6 18L18 6M6 6l12 12"></path></svg>
          </button>
        </div>

        {/* Tab Toggle: Buy More vs Sell */}
        <div className="px-5 pt-3 shrink-0">
          <div className="grid grid-cols-2 gap-2 p-1 bg-gray-100 dark:bg-gray-750 rounded-xl">
            <button
              type="button"
              data-testid="trade-tab-buy"
              onClick={() => setTab('BUY')}
              className={`py-2 text-xs font-black rounded-lg transition-all cursor-pointer ${
                tab === 'BUY'
                  ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              🟢 {language === 'tr' ? 'ALIM EKLE (DCA)' : 'BUY MORE (DCA)'}
            </button>
            <button
              type="button"
              data-testid="trade-tab-sell"
              onClick={() => setTab('SELL')}
              className={`py-2 text-xs font-black rounded-lg transition-all cursor-pointer ${
                tab === 'SELL'
                  ? 'bg-rose-600 text-white shadow-md shadow-rose-600/30'
                  : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              🔴 {language === 'tr' ? 'HİSSE SAT' : 'SELL SHARES'}
            </button>
          </div>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} noValidate className="flex flex-col flex-1 overflow-hidden">
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            
            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-600 dark:text-rose-400">
                ⚠️ {errorMsg}
              </div>
            )}

            {tab === 'BUY' ? (
              /* BUY MORE FLOW */
              <>
                {/* Quick Cash Injection Budget Selector */}
                <div className="bg-blue-50/60 dark:bg-blue-950/40 p-3.5 rounded-2xl border border-blue-200 dark:border-blue-900/60 space-y-2.5">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-bold text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
                      <span>💰</span>
                      <span>{language === 'tr' ? 'Nakit Bütçesi ile Al (Cash Injection):' : 'Inject Cash Budget:'}</span>
                    </span>
                    <span className="text-[11px] text-blue-700 dark:text-blue-300 font-mono">
                      {language === 'tr' ? 'Mevcut Değer:' : 'Curr Val:'} {currencySymbol}{(holding.shares * holding.currentPrice).toFixed(0)}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {[1000, 2500, 5000].map((cashAmt) => {
                      const qty = priceInput > 0 ? Math.floor(cashAmt / priceInput) : 0;
                      return (
                        <button
                          key={cashAmt}
                          type="button"
                          onClick={() => setSharesStr(String(qty))}
                          className="px-2.5 py-1 text-xs font-bold rounded-lg bg-white dark:bg-gray-800 hover:bg-blue-100 dark:hover:bg-blue-900 text-blue-800 dark:text-blue-200 border border-blue-200 dark:border-blue-800 transition-all cursor-pointer shadow-xs"
                        >
                          +{currencySymbol}{cashAmt.toLocaleString()} ({qty} lot)
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setSharesStr(String(holding.shares))}
                      className="px-2.5 py-1 text-xs font-bold rounded-lg bg-white dark:bg-gray-800 hover:bg-blue-100 dark:hover:bg-blue-900 text-blue-800 dark:text-blue-200 border border-blue-200 dark:border-blue-800 transition-all cursor-pointer shadow-xs"
                    >
                      1x Eşit Lot (+{holding.shares} lot)
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                      {t.tradeModal.sharesToBuy} *
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0.0001"
                      step="any"
                      required
                      data-testid="buy-shares-input"
                      value={sharesStr}
                      onChange={(e) => setSharesStr(e.target.value)}
                      placeholder="e.g. 50"
                      className="w-full bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 outline-none text-gray-900 dark:text-white font-bold"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                      {language === 'tr' ? `Alış Fiyatı (${currencySymbol}) *` : `Purchase Price (${currencySymbol}) *`}
                    </label>
                    <input
                      type="number"
                      inputMode="decimal"
                      min="0.0001"
                      step="any"
                      required
                      data-testid="buy-price-input"
                      value={priceStr}
                      onChange={(e) => setPriceStr(e.target.value)}
                      className="w-full bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 outline-none text-gray-900 dark:text-white font-bold"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                    🗓️ {language === 'tr' ? 'İşlem Tarihi' : 'Execution Date'}
                  </label>
                  <input
                    type="date"
                    required
                    value={tradeDate}
                    onChange={(e) => setTradeDate(e.target.value)}
                    className="w-full bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm focus:ring-2 focus:ring-emerald-500 outline-none text-gray-900 dark:text-white font-medium"
                  />
                </div>

                {/* Stop Loss Conflict Advisory if Near Stop */}
                {holding.distanceToStop < 3 && holding.stopLoss > 0 && (
                  <div className="bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 rounded-xl p-3 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                    <strong className="block font-black text-amber-800 dark:text-amber-300 flex items-center gap-1">
                      <span>⚠️</span>
                      <span>{language === 'tr' ? 'Kritik Risk Uyarısı: Stop Seviyesine Çok Yakın!' : 'Critical Risk Alert: Near Stop Loss!'}</span>
                    </strong>
                    <p className="text-[11px] leading-relaxed">
                      {language === 'tr'
                        ? `Fiyat (₺${holding.currentPrice.toFixed(2)}) mevcut Stop Loss'un (₺${holding.stopLoss.toFixed(2)}) sadece %${holding.distanceToStop.toFixed(1)} üzerinde. Eğer stop seviyenizi güncellemeden nakit eklerseniz, yarın ufak bir geri çekilmede çift lotla stop olursunuz! Tavsiye: Ya işlemi 'DCA Modu'na alın ya da stop mesafenizi 2. teknik desteğe çekin.`
                        : `Current price is only ${holding.distanceToStop.toFixed(1)}% above Stop Loss. If you inject cash without widening stop, you risk stopping out on double shares.`}
                    </p>
                  </div>
                )}

                {/* Dynamic Blended Average & Breakeven Simulator */}
                {(() => {
                  const newCurrentVal = newTotalShares * (holding.currentPrice || buyExecPrice);
                  const newTotalPnlAmt = newCurrentVal - (newTotalShares * newBlendedCost);
                  const newTotalPnlPct = newBlendedCost > 0 ? ((holding.currentPrice - newBlendedCost) / newBlendedCost) * 100 : 0;
                  const reqBreakevenPct = holding.currentPrice > 0 ? ((newBlendedCost - holding.currentPrice) / holding.currentPrice) * 100 : 0;
                  const oldReqBreakevenPct = holding.currentPrice > 0 ? ((holding.entryPrice - holding.currentPrice) / holding.currentPrice) * 100 : 0;

                  return (
                    <>
                      <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-2xl p-4 space-y-2.5">
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-gray-600 dark:text-gray-400">{language === 'tr' ? 'Yeni Toplam Adet:' : 'New Total Position:'}</span>
                          <span className="font-bold text-gray-900 dark:text-white font-mono">{newTotalShares.toLocaleString()} {t.common.shares}</span>
                        </div>
                        <div className="flex justify-between items-center text-xs">
                          <span className="text-gray-600 dark:text-gray-400">{language === 'tr' ? 'Yatırılacak Tutar:' : 'Injected Capital:'}</span>
                          <span className="font-semibold text-gray-900 dark:text-white font-mono">{currencySymbol}{additionalCost.toLocaleString(language === 'tr' ? 'tr-TR' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        </div>
                        
                        <div className="pt-2 border-t border-emerald-200 dark:border-emerald-800 flex justify-between items-center">
                          <span className="text-xs font-bold text-emerald-900 dark:text-emerald-200">{t.tradeModal.newBlendedCost}:</span>
                          <div className="text-right">
                            <span className="text-base font-black text-emerald-600 dark:text-emerald-400 font-mono">
                              {currencySymbol}{newBlendedCost.toFixed(2)}
                            </span>
                            <span className={`text-[11px] block font-semibold ${costDiff <= 0 ? 'text-emerald-500' : 'text-amber-500'}`}>
                              {costDiff <= 0 
                                ? (language === 'tr' ? `(Maliyet ₺${Math.abs(costDiff).toFixed(2)} aşağı çekildi)` : `(${currencySymbol}${Math.abs(costDiff).toFixed(2)} lower cost)`) 
                                : `(+${currencySymbol}${costDiff.toFixed(2)})`}
                            </span>
                          </div>
                        </div>

                        {/* Breakeven & Loss Reduction Simulator */}
                        {buyAdditionalShares > 0 && holding.pnlPercent < 0 && (
                          <div className="mt-2 pt-2 border-t border-emerald-200/80 dark:border-emerald-800/80 grid grid-cols-2 gap-2 text-center text-xs">
                            <div className="bg-white/80 dark:bg-gray-850 p-2 rounded-xl border border-emerald-200 dark:border-emerald-800">
                              <span className="text-[10px] text-gray-500 block">{language === 'tr' ? 'Yeni Zarar Oranı' : 'New Loss %'}</span>
                              <span className="font-bold text-rose-600 font-mono">
                                {newTotalPnlPct.toFixed(2)}%
                              </span>
                              <span className="text-[9px] text-gray-400 block line-through">
                                {holding.pnlPercent.toFixed(2)}%
                              </span>
                            </div>
                            <div className="bg-white/80 dark:bg-gray-850 p-2 rounded-xl border border-emerald-200 dark:border-emerald-800">
                              <span className="text-[10px] text-gray-500 block">{language === 'tr' ? 'Başa Baş İçin Gereken' : 'Needed for Breakeven'}</span>
                              <span className="font-bold text-emerald-600 font-mono">
                                +%{Math.max(0, reqBreakevenPct).toFixed(2)}
                              </span>
                              <span className="text-[9px] text-gray-400 block line-through">
                                +%{Math.max(0, oldReqBreakevenPct).toFixed(2)}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* DCA Lot History & Merging Disclosure */}
                      <div className="p-3 bg-blue-50/70 dark:bg-blue-950/40 rounded-xl border border-blue-200/80 dark:border-blue-900/50 text-[11px] text-blue-800 dark:text-blue-300 flex items-start gap-2">
                        <span className="text-blue-500 mt-0.5">ℹ️</span>
                        <div>
                          <span className="font-bold block">
                            {language === 'tr' ? 'DCA Birleştirme & Lot Şeffaflığı' : 'DCA Merging & Lot Transparency'}
                          </span>
                          <span>
                            {language === 'tr'
                              ? 'Bu işlem mevcut açık pozisyonunuza eklenerek yeni ağırlıklı ortalama maliyetiniz güncellenir. Aynı zamanda bağımsız bir emir lotu olarak işlem geçmişinde saklanır.'
                              : 'This tranche merges into your open position to update blended cost basis, while preserving the individual executed order lot with its fill timestamp and price.'}
                          </span>
                        </div>
                      </div>
                    </>
                  );
                })()}
              </>
            ) : (
              /* SELL SHARES FLOW */
              <>
                {reservedSellShares > 0 && (
                  <div
                    data-testid="sell-reservation-banner"
                    className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 font-bold">
                      <span>
                        ⏳ {language === 'tr' ? 'Bekleyen Satış Rezervasyonu' : 'Pending Sell Reservation'}
                      </span>
                      <span data-testid="sell-available-shares" className="font-mono font-black">
                        {availableSellShares.toLocaleString()} {language === 'tr' ? 'müsait' : 'available'}
                      </span>
                    </div>
                    <div className="text-[11px] opacity-90">
                      {language === 'tr'
                        ? `Onaylı: ${holding.shares.toLocaleString()} · Rezerve (bekleyen): ${reservedSellShares.toLocaleString()} · Satılabilir: ${availableSellShares.toLocaleString()}`
                        : `Confirmed: ${holding.shares.toLocaleString()} · Reserved pending: ${reservedSellShares.toLocaleString()} · Available: ${availableSellShares.toLocaleString()}`}
                    </div>
                  </div>
                )}

                {isOversellRequested && (
                  <div
                    data-testid="sell-oversell-warning"
                    className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300"
                  >
                    ⚠️{' '}
                    {language === 'tr'
                      ? `İstenen satış (${sharesInput}) kullanılabilir adedi (${availableSellShares}) aşıyor.`
                      : `Requested sell (${sharesInput}) exceeds available non-reserved shares (${availableSellShares}).`}
                  </div>
                )}

                {/* Institutional Scale-Out Tranches Quick Selector */}
                {(() => {
                  const t1Shares = Math.max(1, Math.ceil(holding.shares * 0.5));
                  const t2Shares = Math.max(0, holding.shares - t1Shares);
                  const defaultStop = holding.stopLoss > 0 ? holding.stopLoss : Number((holding.entryPrice * 0.95).toFixed(2));
                  const calcT2 = Number((holding.entryPrice + 2 * Math.abs(holding.entryPrice - defaultStop)).toFixed(2));
                  const t2Price = holding.targetPrice && holding.targetPrice > 0 ? holding.targetPrice : calcT2;
                  const t1Price = holding.targetPrice && holding.targetPrice > 0 && holding.targetPrice < t2Price
                    ? holding.targetPrice
                    : Number((holding.entryPrice + Math.abs(holding.entryPrice - defaultStop)).toFixed(2));

                  const isT1Hit = Boolean(holding.currentPrice >= t1Price);

                  return (
                    <div className="bg-gradient-to-r from-blue-50 to-indigo-50 dark:from-blue-950/40 dark:to-indigo-950/40 border border-blue-200 dark:border-blue-800/80 rounded-2xl p-3.5 space-y-2">
                      <div className="flex justify-between items-center">
                        <span className="text-xs font-black text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
                          <span>🎯</span>
                          <span>
                            {language === 'tr' ? `Hedef Çıkış Dilimleri (${holding.shares} adet):` : `Target Exit Tranches (${holding.shares} shs held):`}
                          </span>
                        </span>
                        <span className="text-[10px] text-gray-500 dark:text-gray-400 font-semibold">
                          {language === 'tr' ? '50/50 Kuralı' : '50/50 Scale-Out Rule'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        {/* Target 1 Tranche Button */}
                        <button
                          type="button"
                          onClick={() => {
                            setSharesStr(String(t1Shares));
                            setPriceStr(String(holding.currentPrice >= t1Price ? holding.currentPrice : t1Price));
                          }}
                          className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer shadow-xs ${
                            isT1Hit
                              ? 'bg-emerald-500/10 border-emerald-400 dark:border-emerald-600 hover:bg-emerald-500/20'
                              : 'bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 hover:border-emerald-400 dark:hover:border-emerald-600'
                          }`}
                        >
                          <div className="flex justify-between items-center">
                            <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
                              {language === 'tr' ? 'Hedef 1 (%50)' : 'Target 1 (50%)'}
                            </span>
                            {isT1Hit && (
                              <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-600 text-white animate-pulse">
                                {language === 'tr' ? '✓ BÖLGEDE' : '✓ IN ZONE'}
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-black text-gray-900 dark:text-white mt-1">
                            {language === 'tr' ? `${t1Shares} adet sat` : `Sell ${t1Shares} shares`}
                          </div>
                          <div className="text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">
                            @ {currencySymbol}{t1Price.toFixed(2)} {language === 'tr' ? 'hedef' : 'target'}
                          </div>
                        </button>

                        {/* Target 2 Tranche Button */}
                        <button
                          type="button"
                          onClick={() => {
                            const exitQty = t2Shares > 0 ? t2Shares : holding.shares;
                            setSharesStr(String(exitQty));
                            setPriceStr(String(holding.currentPrice >= t2Price ? holding.currentPrice : t2Price));
                          }}
                          className="p-2.5 rounded-xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:border-purple-400 dark:hover:border-purple-600 text-left transition-all cursor-pointer shadow-xs"
                        >
                          <div className="flex justify-between items-center">
                            <span className="text-[10px] font-black text-purple-600 dark:text-purple-400 uppercase tracking-wider">
                              {language === 'tr' ? 'Hedef 2 (%50)' : 'Target 2 (50%)'}
                            </span>
                            <span className="text-[9px] font-bold text-gray-400">
                              {language === 'tr' ? 'Koşucu' : 'Runner'}
                            </span>
                          </div>
                          <div className="text-sm font-black text-gray-900 dark:text-white mt-1">
                            {language === 'tr' ? `${t2Shares > 0 ? t2Shares : holding.shares} adet sat` : `Sell ${t2Shares > 0 ? t2Shares : holding.shares} shares`}
                          </div>
                          <div className="text-[10px] text-gray-500 dark:text-gray-400 mt-0.5">
                            @ {currencySymbol}{t2Price.toFixed(2)} {language === 'tr' ? 'koşucu' : 'runner'}
                          </div>
                        </button>
                      </div>

                      <p className="text-[10px] text-blue-700 dark:text-blue-300">
                        💡 <em>{language === 'tr'
                          ? `İpucu: Hedef 1 kârı kilitler. Kalan hisselerin zarar kesini başabaşa (${currencySymbol}${holding.entryPrice.toFixed(2)}) çekmeyi unutmayın.`
                          : `Tip: Selling Target 1 locks in gains. Always trail stop to breakeven (${currencySymbol}${holding.entryPrice.toFixed(2)}) on remaining shares.`}</em>
                      </p>
                    </div>
                  );
                })()}

                {/* Tranche / Lot-Matching Cost Basis Selector */}
                {priorBuys.length > 0 && (
                  <div className="bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-2xl p-3.5 space-y-2">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-black text-blue-900 dark:text-blue-200 flex items-center gap-1.5">
                        <span>🏷️</span>
                        <span>{language === 'tr' ? 'Maliyet Esası (Lot / Tranche Eşleştirme):' : 'Cost Basis (Lot / Tranche Matching):'}</span>
                      </span>
                      {exactMatchingBuy && (
                        <span className="text-[9px] font-black px-2 py-0.5 rounded bg-emerald-600 text-white animate-pulse">
                          {language === 'tr' ? '✓ EŞLEŞEN TRANCHE' : '✓ MATCHING TRANCHE'}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setUseTrancheMatch(false);
                          setSelectedTranchePrice(null);
                        }}
                        className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                          !useTrancheMatch || (!exactMatchingBuy && selectedTranchePrice === null)
                            ? 'bg-white dark:bg-gray-800 border-blue-500 shadow-xs ring-1 ring-blue-500'
                            : 'bg-white/60 dark:bg-gray-800/60 border-gray-200 dark:border-gray-700 opacity-75'
                        }`}
                      >
                        <span className="text-[10px] block font-semibold text-gray-500 dark:text-gray-400">
                          {language === 'tr' ? 'Portföy Havuz Ortalaması' : 'Holding Blended Average'}
                        </span>
                        <span className="font-black text-xs text-gray-900 dark:text-white mt-0.5 block">
                          {currencySymbol}{holding.entryPrice.toFixed(2)}
                        </span>
                      </button>

                      {exactMatchingBuy ? (
                        <button
                          type="button"
                          onClick={() => {
                            setUseTrancheMatch(true);
                            setSelectedTranchePrice(Number(exactMatchingBuy.price));
                          }}
                          className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all ${
                            useTrancheMatch
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500 shadow-xs ring-1 ring-emerald-500'
                              : 'bg-white/60 dark:bg-gray-800/60 border-gray-200 dark:border-gray-700 opacity-75'
                          }`}
                        >
                          <span className="text-[10px] block font-semibold text-emerald-600 dark:text-emerald-400">
                            {language === 'tr' ? `Alım Tranche'ı (${exactMatchingBuy.quantity} lot)` : `Buy Tranche (${exactMatchingBuy.quantity} shs)`}
                          </span>
                          <span className="font-black text-xs text-emerald-700 dark:text-emerald-300 mt-0.5 block">
                            {currencySymbol}{Number(exactMatchingBuy.price).toFixed(2)}
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const latestBuy = priorBuys[priorBuys.length - 1];
                            setUseTrancheMatch(true);
                            setSelectedTranchePrice(Number(latestBuy.price));
                            setSharesStr(String(latestBuy.quantity));
                          }}
                          className="p-2.5 rounded-xl bg-white dark:bg-gray-800 border border-dashed border-gray-300 dark:border-gray-600 text-left cursor-pointer hover:border-blue-400 transition-all"
                        >
                          <span className="text-[10px] block text-gray-500 dark:text-gray-400">
                            {language === 'tr' ? `Son Alım (${priorBuys[priorBuys.length - 1].quantity} lot)` : `Last Buy (${priorBuys[priorBuys.length - 1].quantity} shs)`}
                          </span>
                          <span className="font-black text-xs text-blue-600 dark:text-blue-400 mt-0.5 block">
                            {currencySymbol}{Number(priorBuys[priorBuys.length - 1].price).toFixed(2)}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex justify-between items-center mb-1">
                      <label className="text-xs font-bold text-gray-700 dark:text-gray-300">
                        {t.tradeModal.sharesToSell} *
                      </label>
                      <div className="flex space-x-1">
                        {[25, 50, 100].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => handleQuickPercent(pct)}
                            className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-gray-200 dark:bg-gray-700 hover:bg-gray-300 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-300 transition-colors cursor-pointer"
                          >
                            {pct === 100 ? (language === 'tr' ? 'TÜMÜ' : 'MAX') : `%${pct}`}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      data-testid="sell-shares-input"
                      type="number"
                      inputMode="decimal"
                      min="0.0001"
                      step="any"
                      required
                      value={sharesStr}
                      onChange={(e) => setSharesStr(e.target.value)}
                      className="w-full bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm focus:ring-2 focus:ring-rose-500 outline-none text-gray-900 dark:text-white font-bold"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                      {language === 'tr' ? `Satış Fiyatı (${currencySymbol}) *` : `Selling Price (${currencySymbol}) *`}
                    </label>
                    <input
                      data-testid="sell-price-input"
                      type="number"
                      inputMode="decimal"
                      min="0.0001"
                      step="any"
                      required
                      value={priceStr}
                      onChange={(e) => setPriceStr(e.target.value)}
                      className="w-full bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm focus:ring-2 focus:ring-rose-500 outline-none text-gray-900 dark:text-white font-bold"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                    🗓️ {language === 'tr' ? 'Satış Tarihi' : 'Execution Date (Date Sold)'}
                  </label>
                  <input
                    type="date"
                    required
                    value={tradeDate}
                    onChange={(e) => setTradeDate(e.target.value)}
                    className="w-full bg-gray-50 dark:bg-gray-900 border border-gray-300 dark:border-gray-600 rounded-xl px-3 py-2.5 text-sm focus:ring-2 focus:ring-rose-500 outline-none text-gray-900 dark:text-white font-medium"
                  />
                </div>

                {/* Dynamic Realized P&L Preview Box */}
                <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-2xl p-4 space-y-2">
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-gray-600 dark:text-gray-400">{language === 'tr' ? 'Elde Edilen Nakit:' : 'Total Proceeds (Cash):'}</span>
                    <span className="font-bold text-gray-900 dark:text-white">
                      {currencySymbol}{(sellShares * sellExecPrice).toLocaleString(language === 'tr' ? 'tr-TR' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-gray-600 dark:text-gray-400">{language === 'tr' ? 'Hesaba Esas Maliyet:' : 'Applied Cost Basis:'}</span>
                    <span className="font-bold text-gray-900 dark:text-white">
                      {currencySymbol}{effectiveCostBasis.toFixed(2)} {effectiveCostBasis !== holding.entryPrice ? (language === 'tr' ? '(Tranche Eşleşmesi)' : '(Tranche Matched)') : (language === 'tr' ? '(Portföy Ort.)' : '(Blended Avg)')}
                    </span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className="text-gray-600 dark:text-gray-400">{t.tradeModal.remainingShares}:</span>
                    <span className="font-bold text-gray-900 dark:text-white">
                      {isFullExit 
                        ? (language === 'tr' ? '0 (Tamamen Kapatıldı)' : '0 (Full Position Exit)') 
                        : `${remainingShares.toLocaleString()} ${t.common.shares}`}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-rose-200 dark:border-rose-800 flex justify-between items-center">
                    <span className="text-xs font-bold text-rose-900 dark:text-rose-200">{t.tradeModal.realizedPnl}:</span>
                    <div className="text-right">
                      <span className={`text-base font-black ${realizedPnl >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                        {realizedPnl >= 0 ? '+' : ''}{currencySymbol}{realizedPnl.toLocaleString(language === 'tr' ? 'tr-TR' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                      <span className={`text-[11px] block font-semibold ${realizedPnl >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                        ({realizedPnl >= 0 ? '+' : ''}{realizedPnlPct.toFixed(2)}%)
                      </span>
                    </div>
                  </div>
                </div>

                {/* Cost-Reduction (Maliyet Düşürme / House Money) Mode */}
                {!isFullExit && remainingShares > 0 && (
                  <div className="bg-gradient-to-r from-emerald-50 to-teal-50 dark:from-emerald-950/40 dark:to-teal-950/40 border border-emerald-200 dark:border-emerald-800 rounded-2xl p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <label className="flex items-start gap-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={reduceCostBasis}
                          onChange={(e) => setReduceCostBasis(e.target.checked)}
                          className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-gray-300 dark:border-gray-600"
                        />
                        <div>
                          <span className="text-xs font-black text-emerald-950 dark:text-emerald-200 block">
                            {language === 'tr' ? '🛡️ Maliyet Düşürme Modu (Netting)' : '🛡️ Cost-Reduction Mode (Netting)'}
                          </span>
                          <span className="text-[11px] text-gray-600 dark:text-gray-300 leading-tight block mt-0.5">
                            {language === 'tr' 
                              ? 'Kârı kalan hisselerin maliyetinden düş. Birden çok işlemle anapara sıfırlanıp hisse "Bedava Hisse (House Money)" olur.'
                              : 'Deduct trade profit from remaining shares cost basis to drive cost toward zero (House Money).'}
                          </span>
                        </div>
                      </label>
                    </div>

                    {reduceCostBasis && (
                      <div className="pt-2 border-t border-emerald-200/80 dark:border-emerald-800/80 space-y-2">
                        {(() => {
                          const remainingBaseCost = Math.max(0, (holding.shares * holding.entryPrice) - (sellShares * effectiveCostBasis));
                          const baseRemainingAvg = remainingShares > 0 ? (remainingBaseCost / remainingShares) : holding.entryPrice;
                          const profitDeduction = realizedPnl > 0 ? realizedPnl : 0;
                          const simulatedNetCost = Math.max(0, remainingBaseCost - profitDeduction);
                          const simulatedNewAvg = remainingShares > 0 ? (simulatedNetCost / remainingShares) : 0;
                          const isHouseMoney = simulatedNewAvg <= 0.001;
                          const costReductionPerShare = baseRemainingAvg - simulatedNewAvg;

                          return (
                            <>
                              <div className="grid grid-cols-2 gap-2 text-xs">
                                <div className="bg-white/90 dark:bg-gray-800/90 p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-900/60">
                                  <span className="text-[10px] text-gray-500 dark:text-gray-400 block font-semibold">
                                    {language === 'tr' ? 'Mevcut Kalan Lot' : 'Remaining Shares'}
                                  </span>
                                  <span className="font-bold text-gray-900 dark:text-white font-mono mt-0.5 block">
                                    {remainingShares.toLocaleString()} {t.common.shares}
                                  </span>
                                  <span className="text-[10px] text-gray-400 font-mono">
                                    @ {currencySymbol}{baseRemainingAvg.toFixed(4)}
                                  </span>
                                </div>

                                <div className="bg-white/90 dark:bg-gray-800/90 p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-900/60">
                                  <span className="text-[10px] text-gray-500 dark:text-gray-400 block font-semibold">
                                    {language === 'tr' ? 'Düşülecek Net Kâr' : 'Profit Deducted'}
                                  </span>
                                  <span className={`font-bold font-mono mt-0.5 block ${realizedPnl > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-500'}`}>
                                    {realizedPnl > 0 ? `+${currencySymbol}${realizedPnl.toFixed(2)}` : `${currencySymbol}0.00`}
                                  </span>
                                  <span className="text-[10px] text-gray-400">
                                    {realizedPnl > 0 ? (language === 'tr' ? 'Maliyete yedirilir' : 'Applied to basis') : (language === 'tr' ? 'Kâr yok' : 'No gain')}
                                  </span>
                                </div>
                              </div>

                              <div className="bg-emerald-600/10 dark:bg-emerald-500/10 border border-emerald-400/40 dark:border-emerald-600/40 rounded-xl p-2.5 flex items-center justify-between">
                                <div>
                                  <span className="text-[11px] font-black text-emerald-900 dark:text-emerald-200 block">
                                    {language === 'tr' ? 'Yeni Efektif Birim Maliyet:' : 'New Effective Cost Basis:'}
                                  </span>
                                  {isHouseMoney ? (
                                    <span className="inline-flex items-center gap-1 text-xs font-black text-amber-600 dark:text-amber-300 animate-pulse mt-0.5">
                                      👑 BEDAVA HİSSE (HOUSE MONEY)
                                    </span>
                                  ) : (
                                    <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold block">
                                      {costReductionPerShare > 0 
                                        ? (language === 'tr' ? `(Hisse başı ₺${costReductionPerShare.toFixed(4)} ucuzladı)` : `(${currencySymbol}${costReductionPerShare.toFixed(4)} lower per share)`)
                                        : (language === 'tr' ? 'Maliyet korundu' : 'Cost maintained')}
                                    </span>
                                  )}
                                </div>
                                <div className="text-right">
                                  <span className="text-base font-black text-emerald-700 dark:text-emerald-300 font-mono">
                                    {isHouseMoney ? `${currencySymbol}0.00` : `${currencySymbol}${simulatedNewAvg.toFixed(4)}`}
                                  </span>
                                </div>
                              </div>
                            </>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

          </div>

          {/* Fixed Footer Buttons (Always Visible on Mobile) */}
          <div className="px-5 py-3.5 bg-gray-50 dark:bg-gray-900/60 border-t border-gray-200 dark:border-gray-700 flex items-center justify-end space-x-3 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-xs font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
            >
              {t.common.cancel}
            </button>
            <button
              data-testid="trade-submit-button"
              type="submit"
              disabled={isSubmitting}
              className={`px-6 py-2.5 text-xs font-black text-white rounded-xl transition-all shadow-md cursor-pointer active:scale-95 flex items-center space-x-1.5 disabled:opacity-60 disabled:cursor-not-allowed ${
                tab === 'BUY'
                  ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/30'
                  : 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/30'
              }`}
            >
              {isSubmitting ? (
                <>
                  <svg className="animate-spin -ml-1 mr-2 h-4 w-4 text-white" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  <span>{language === 'tr' ? 'İşleniyor...' : 'Processing...'}</span>
                </>
              ) : (
                tab === 'BUY' 
                  ? (language === 'tr' ? 'Alım Emrini Onayla' : 'Confirm Purchase (DCA Lot)') 
                  : isFullExit 
                    ? (language === 'tr' ? 'Tüm Pozisyonu Kapat' : 'Confirm Full Exit') 
                    : (language === 'tr' ? 'Kısmi Satışı Onayla' : 'Confirm Partial Sell')
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
