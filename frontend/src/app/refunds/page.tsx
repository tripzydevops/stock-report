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
      subtitleEn="How Pro and Pro+ plan cancellation and 14-day refund requests work on MarketPulse."
      subtitleTr="MarketPulse Pro ve Pro+ planlarında iptal ve 14 günlük iade taleplerinin işleyişi."
      activePath="/refunds"
    >
      {isTr ? (
        <>
          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">1. Plan İptali ve Yenileme</h2>
            <p>
              <code>/billing</code> üzerinden kripto veya dönemlik fatura ile alınan <strong>Pro</strong> ve{' '}
              <strong>Pro+</strong> erişimleri yalnızca ödenen dönem için geçerlidir ve otomatik olarak yenilenmez; dönem sonunda
              ek bir işlem yapmazsanız hesabınız otomatik olarak <strong>Free</strong> plana döner. Kart tabanlı otomatik
              yenilenen abonelikler devreye alındığında, yenileme tarihinden önce <strong>support@marketpulse.app</strong>{' '}
              üzerinden veya ödeme sağlayıcısının müşteri bağlantısından iptal edilebilir.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">2. 14 Günlük İade Politikası</h2>
            <p>
              İlk <strong>Pro</strong> veya <strong>Pro+</strong> satın alımınızdan itibaren <strong>14 gün içinde</strong>{' '}
              memnun kalmazsanız iade talep edebilirsiniz. Onaylanan iadeler, kripto ödemelerde ağ işlem ücretleri (gas fee)
              hariç olmak üzere, 5–10 iş günü içinde orijinal ödeme kanalınıza aktarılır.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">3. İade Talebi Nasıl Yapılır?</h2>
            <p>
              Kayıtlı e-posta adresiniz, fatura kimliğiniz ve işlem referansınızla <strong>support@marketpulse.app</strong>{' '}
              adresine e-posta gönderin. Talepler en geç 3 iş günü içinde yanıtlanır.
            </p>
          </section>
        </>
      ) : (
        <>
          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">1. Plan Cancellation &amp; Renewal</h2>
            <p>
              <strong>Pro</strong> and <strong>Pro+</strong> periods purchased via invoice/crypto checkout on{' '}
              <code>/billing</code> are fixed-term and do not automatically renew; when your paid period ends, your account
              automatically reverts to the <strong>Free</strong> tier unless you choose to renew. If recurring card billing is
              enabled via a payment provider, you may cancel before the next renewal date via the provider&apos;s billing link or
              by emailing <strong>support@marketpulse.app</strong>.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">2. 14-Day Refund Eligibility</h2>
            <p>
              If you are not satisfied with your initial <strong>Pro</strong> or <strong>Pro+</strong> purchase, you may request
              a refund within <strong>14 days</strong> of activation. Approved refunds are processed within 5–10 business days to
              your original payment method (excluding non-recoverable blockchain network fees for crypto payments).
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">3. How to Request a Refund</h2>
            <p>
              Email <strong>support@marketpulse.app</strong> from your registered account email with your invoice ID or
              transaction reference. We review and respond to all requests within 3 business days.
            </p>
          </section>
        </>
      )}
    </LegalPageShell>
  );
}
