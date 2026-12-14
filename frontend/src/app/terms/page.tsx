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
            <h2 className="text-base font-bold text-white">1. İşletmeci ve Hizmetin Kapsamı (SPK Uyarısı)</h2>
            <p>
              MarketPulse platformu <strong>[Şirket Ünvanı — Lansman Öncesi Güncellenecek]</strong> (&ldquo;MarketPulse&rdquo;)
              tarafından işletilmektedir. Platform; BIST, ABD hisse senetleri, ETF, REIT, BDC ve TEFAS fonları için veri
              görselleştirme, kantitatif tarama, portföy risk analitiği, işlem günlüğü ve yapay zeka destekli karar destek
              yazılımı sunar. MarketPulse; SPK, SEC, FCA veya ESMA nezdinde yetkili bir yatırım danışmanı veya aracı kurum{' '}
              <strong>değildir</strong>. Hiçbir sinyal, skor, değerleme göstergesi veya AI Copilot çıktısı kişiselleştirilmiş
              yatırım tavsiyesi değildir.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">2. Hesap ve Kabul Edilebilir Kullanım</h2>
            <p>
              Platformu kullanmak için en az 18 yaşında olmanız gerekir. Hesap güvenliğinizden siz sorumlusunuz. Piyasa
              verilerinin otomatik olarak kazınması (scraping), toplu kopyalanması veya izinsiz üçüncü taraflara yeniden
              dağıtılması yasaktır.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">3. Planlar (Free / Pro / Pro+) ve Faturalandırma</h2>
            <p>
              MarketPulse <strong>Free</strong>, <strong>Pro</strong> ve <strong>Pro+</strong> planları sunar. Ücretli planlar{' '}
              <code>/billing</code> sayfası üzerinden dönemlik ödeme (onaylı kripto fatura veya desteklenen ödeme sağlayıcısı)
              ile etkinleştirilir. Dönemlik kripto faturaları otomatik yenilenmez; süre sonunda yenileme kullanıcı onayına
              tabidir. İleride kart tabanlı otomatik yenilenen abonelik sunulması halinde iptal ve yenileme koşulları ödeme
              ekranında açıkça gösterilir.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">4. Piyasa Verileri, Sorumluluk Sınırı ve Tazminat</h2>
            <p>
              Fiyatlar, finansal tablolar ve temettü verileri gecikmeli veya gün sonu (EOD) olabilir ve &ldquo;olduğu gibi&rdquo;
              sunulur. Geçmiş backtest ve sinyal sonuçları gelecekteki getirileri garanti etmez. Yürürlükteki hukukun izin
              verdiği azami ölçüde, MarketPulse&apos;un bu koşullardan doğan toplam sorumluluğu son 12 ayda platforma ödediğiniz
              toplam abonelik tutarı ile sınırlıdır. Bu koşulların ihlalinden doğan üçüncü taraf taleplerine karşı MarketPulse&apos;u
              tazmin etmeyi kabul edersiniz.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">5. Koşullarda Değişiklik, Uygulanacak Hukuk ve Uyuşmazlık</h2>
            <p>
              Bu koşullar zaman zaman güncellenebilir; önemli değişiklikler platform üzerinden veya e-posta ile duyurulur. Bu
              koşullar <strong>[Şirket Kuruluş Ülkesi / Yetkili Yargı Alanı]</strong> hukukuna tabidir ve uyuşmazlıklarda ilgili
              yargı alanı mahkemeleri yetkilidir. Sorularınız için <strong>support@marketpulse.app</strong> adresine
              ulaşabilirsiniz.
            </p>
          </section>
        </>
      ) : (
        <>
          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">1. Operator &amp; Non-Advisory Scope</h2>
            <p>
              MarketPulse is operated by <strong>[Legal Entity Name — To Be Completed Pre-Launch]</strong>{' '}
              (&ldquo;MarketPulse&rdquo;). We provide quantitative screening, portfolio risk analytics, trade journaling, dividend
              forecasting, and AI-assisted educational research software across global and BIST securities. MarketPulse is{' '}
              <strong>not</strong> a registered investment adviser, broker-dealer, fiduciary, or financial planner (SEC, FCA,
              ESMA, or SPK). Nothing on the platform constitutes personalized financial advice or a solicitation to buy, sell, or
              hold any security.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">2. Accounts &amp; Acceptable Use</h2>
            <p>
              You must be at least 18 years old to create an account and are responsible for maintaining the confidentiality of
              your credentials. Automated scraping, bulk redistribution, or commercial resale of platform data without written
              authorization is prohibited.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">3. Plans (Free / Pro / Pro+) &amp; Billing</h2>
            <p>
              MarketPulse offers <strong>Free</strong>, <strong>Pro</strong>, and <strong>Pro+</strong> tiers. Paid access is
              activated per billing period via <code>/billing</code> (currently invoice-based payment with verification, or
              supported payment providers as enabled). Manual invoice periods do not silently auto-renew; if recurring card
              billing is enabled in the future, renewal terms and cancellation controls will be disclosed at checkout.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">4. Market Data, Limitation of Liability &amp; Indemnity</h2>
            <p>
              Market prices, fundamentals, and dividend schedules may be delayed or end-of-day (EOD) and are provided
              &ldquo;as-is&rdquo; without warranty. Historical backtests and signal audit results do not guarantee future
              performance. To the maximum extent permitted by law, MarketPulse&apos;s aggregate liability arising out of these
              Terms is capped at the total fees you paid to MarketPulse in the preceding 12 months. You agree to indemnify and
              hold MarketPulse harmless from third-party claims arising from your breach of these Terms or misuse of the service.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">5. Changes, Governing Law &amp; Disputes</h2>
            <p>
              We may update these Terms from time to time and will notify users of material changes via the platform or email.
              These Terms are governed by the laws of <strong>[Jurisdiction — To Be Completed Pre-Launch]</strong>, and any
              disputes shall be resolved exclusively in the courts of that jurisdiction. Contact:{' '}
              <strong>support@marketpulse.app</strong>.
            </p>
          </section>
        </>
      )}
    </LegalPageShell>
  );
}
