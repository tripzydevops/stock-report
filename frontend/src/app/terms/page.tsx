'use client';

import React from 'react';
import LegalPageShell from '../../components/LegalPageShell';
import { useLanguage } from '../../context/LanguageContext';

export default function TermsPage() {
  const { language } = useLanguage();
  const isTr = language === 'tr';

  return (
    <LegalPageShell
      titleEn="Terms of Service"
      titleTr="Kullanım Koşulları"
      subtitleEn="Rules governing access to and use of the MarketPulse quantitative research and portfolio analytics platform."
      subtitleTr="MarketPulse kantitatif araştırma ve portföy risk analitiği platformunun kullanımına ilişkin koşullar."
      activePath="/terms"
    >
      {isTr ? (
        <>
          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">1. Hizmetin Kapsamı ve Yatırım Tavsiyesi Olmadığı (SPK Uyarısı)</h2>
            <p>
              MarketPulse; BIST, ABD hisse senetleri, ETF, REIT, BDC ve TEFAS fonları için veri görselleştirme, kantitatif
              tarama, portföy risk analitiği, işlem günlüğü ve yapay zeka destekli eğitim/karar destek yazılımı sunar.
              MarketPulse; SPK, SEC, FCA veya ESMA nezdinde yetkili bir yatırım danışmanı, portföy yönetim şirketi veya aracı
              kurum <strong>değildir</strong>. Platformda yer alan hiçbir sinyal, skor, değerleme göstergesi veya AI Copilot
              çıktısı kişiselleştirilmiş yatırım tavsiyesi veya al/sat direktifi niteliği taşımaz.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">2. Hesap ve Kullanım Kuralları</h2>
            <p>
              Platformu kullanmak için en az 18 yaşında olmanız gerekir. Hesap güvenliğinizden ve giriş bilgilerinizin
              gizliliğinden siz sorumlusunuz. Piyasa verilerinin yetkisiz toplu kopyalanması (scraping), yeniden satılması veya
              üçüncü taraflara dağıtılması yasaktır.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">3. Abonelik, Faturalandırma ve İptal</h2>
            <p>
              Ücretli planlar (Plus / Pro) aylık veya yıllık dönemler halinde otomatik yenilenir. Aboneliğinizi hesap ayarları
              veya ödeme sağlayıcınızın müşteri portalı üzerinden istediğiniz zaman iptal edebilirsiniz; iptal edildiğinde
              mevcut ödeme döneminin sonuna kadar erişiminiz devam eder.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">4. Piyasa Verileri ve Sorumluluk Sınırı</h2>
            <p>
              Fiyatlar, finansal tablolar ve temettü verileri gecikmeli veya gün sonu (EOD) olabilir. Geçmiş backtest ve sinyal
              istatistikleri gelecekteki performansı garanti etmez. Tüm alım-satım kararlarınızdan ve olası finansal
              kayıplardan yalnızca kendiniz sorumlusunuz.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">5. İletişim</h2>
            <p>
              Kullanım koşullarıyla ilgili sorularınız için <strong>support@marketpulse.app</strong> adresinden bizimle
              iletişime geçebilirsiniz.
            </p>
          </section>
        </>
      ) : (
        <>
          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">1. Scope of Service &amp; Non-Advisory Status</h2>
            <p>
              MarketPulse provides quantitative screening, portfolio risk analytics, trade journaling, dividend forecasting, and
              AI-assisted educational research tools across global and BIST equities, ETFs, REITs, BDCs, and funds. MarketPulse
              is <strong>not</strong> a registered investment adviser, broker-dealer, fiduciary, or financial planner (SEC, FCA,
              ESMA, or SPK). Nothing on the platform constitutes personalized financial advice or a solicitation to buy, sell, or
              hold any security.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">2. Accounts &amp; Acceptable Use</h2>
            <p>
              You must be at least 18 years old to create an account. You are responsible for safeguarding your login
              credentials. Automated scraping, bulk redistribution, or commercial resale of platform data without written
              authorization is strictly prohibited.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">3. Subscriptions, Billing &amp; Cancellation</h2>
            <p>
              Paid plans renew automatically on a monthly or annual cycle unless canceled prior to the renewal date. You may
              cancel anytime through your billing portal; access remains active until the end of the current paid period. See
              our Refund Policy for refund eligibility.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">4. Market Data &amp; Limitation of Liability</h2>
            <p>
              Market prices, fundamentals, and dividend schedules may be delayed or end-of-day (EOD) and are provided
              &ldquo;as-is&rdquo; without warranty of completeness or timeliness. Historical backtests and signal audit results do
              not guarantee future returns. You bear sole responsibility for your investment decisions.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">5. Contact</h2>
            <p>
              For questions regarding these Terms, contact us at <strong>support@marketpulse.app</strong>.
            </p>
          </section>
        </>
      )}
    </LegalPageShell>
  );
}
