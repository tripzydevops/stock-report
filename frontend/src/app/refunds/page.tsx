'use client';

import React from 'react';
import LegalPageShell from '../../components/LegalPageShell';
import { useLanguage } from '../../context/LanguageContext';

export default function RefundsPage() {
  const { language } = useLanguage();
  const isTr = language === 'tr';

  return (
    <LegalPageShell
      titleEn="Refund & Cancellation Policy"
      titleTr="İade ve İptal Politikası"
      subtitleEn="Transparent subscription cancellation and 14-day refund terms for MarketPulse paid plans."
      subtitleTr="MarketPulse ücretli planları için şeffaf abonelik iptali ve 14 günlük iade koşulları."
      activePath="/refunds"
    >
      {isTr ? (
        <>
          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">1. İstediğiniz Zaman İptal</h2>
            <p>
              Tüm aylık ve yıllık MarketPulse aboneliklerini dilediğiniz zaman faturalandırma panelinizden tek tıkla iptal
              edebilirsiniz. İptal sonrasında yeni dönem ücreti tahsil edilmez ve ödediğiniz dönemin son gününe kadar tüm
              özelliklere erişiminiz devam eder.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">2. 14 Günlük Memnuniyet İadesi</h2>
            <p>
              İlk ücretli abonelik satın alımınızdan itibaren <strong>14 gün içinde</strong> platformdan memnun kalmazsanız,
              herhangi bir gerekçe göstermek zorunda kalmadan tam iade talep edebilirsiniz.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">3. İade Talebi Nasıl Oluşturulur?</h2>
            <p>
              Kayıtlı e-posta adresiniz ve fatura numaranızla <strong>support@marketpulse.app</strong> adresine e-posta
              göndermeniz yeterlidir. Onaylanan iadeler, ödeme sağlayıcınızın işlem süresine bağlı olarak 5–10 iş günü içinde
              orijinal ödeme yönteminize aktarılır.
            </p>
          </section>
        </>
      ) : (
        <>
          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">1. Cancel Anytime</h2>
            <p>
              You may cancel any monthly or annual MarketPulse subscription at any time from your billing portal. No further
              charges will be billed, and you retain full access through the end of your current paid billing period.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">2. 14-Day Refund Guarantee</h2>
            <p>
              If you are not satisfied with your initial paid subscription, you may request a full refund within{' '}
              <strong>14 days</strong> of purchase — no questions asked.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">3. How to Request a Refund</h2>
            <p>
              Email <strong>support@marketpulse.app</strong> from your account email with your receipt or order ID. Approved
              refunds are returned to your original payment method within 5–10 business days, depending on your card issuer or
              payment processor.
            </p>
          </section>
        </>
      )}
    </LegalPageShell>
  );
}
