'use client';

import React from 'react';
import LegalPageShell from '../../components/LegalPageShell';
import { useLanguage } from '../../context/LanguageContext';

export default function PrivacyPage() {
  const { language } = useLanguage();
  const isTr = language === 'tr';

  return (
    <LegalPageShell
      titleEn="Privacy Policy"
      titleTr="Gizlilik Politikası (KVKK & GDPR)"
      subtitleEn="Data controller details, legal bases, subprocessors, retention, and your rights under GDPR and KVKK."
      subtitleTr="Veri sorumlusu bilgileri, hukuki sebepler, alt işleyiciler, saklama süreleri ve KVKK/GDPR haklarınız."
      activePath="/privacy"
    >
      {isTr ? (
        <>
          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">1. Veri Sorumlusu</h2>
            <p>
              Veri Sorumlusu: <strong>[Şirket Ünvanı]</strong>, Adres: <strong>[Kayıtlı Şirket Adresi]</strong>, İletişim:{' '}
              <strong>privacy@marketpulse.app</strong>.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">2. Toplanan Veriler ve Hukuki Sebepler</h2>
            <p>
              Hizmeti sunmak için e-posta adresiniz, kendi girdiğiniz portföy pozisyonları, emir/transfer kayıtları, izleme
              listeleri, AI Copilot sohbet geçmişi ve fatura/ödeme doğrulama kayıtları işlenir. İşlemenin hukuki sebepleri:{' '}
              <strong>sözleşmenin ifası</strong> (hesap ve portföy özelliklerinin sunulması), <strong>meşru menfaat</strong>{' '}
              (güvenlik, suistimal önleme ve hata ayıklama) ve <strong>hukuki yükümlülük</strong> (vergi/muhasebe kayıtları).
              Aracı kurum şifreleriniz asla talep edilmez veya saklanmaz.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">3. Alt İşleyiciler ve Uluslararası Veri Aktarımı</h2>
            <p>
              Hizmeti çalıştırmak için aşağıdaki altyapı sağlayıcılarını kullanıyoruz: <strong>Supabase</strong> (veritabanı,
              kimlik doğrulama ve Satır Düzeyinde Güvenlik — RLS), <strong>Vercel</strong> (web barındırma ve sunucu fonksiyonları)
              ve <strong>Google Gemini API</strong> (AI Copilot yanıtlarının üretilmesi). Bu sağlayıcılar AB/ABD sunucularında
              faaliyet gösterebilir; uluslararası veri aktarımları Standart Sözleşme Maddeleri (SCC) ve uygun güvenlik
              tedbirleri kapsamında gerçekleştirilir.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">4. Çerezler ve Yerel Depolama (localStorage)</h2>
            <p>
              Oturum kimlik doğrulaması için yalnızca zorunlu teknik çerezler ve tema/dil/portföy önbelleği için tarayıcı{' '}
              <code>localStorage</code> kullanılır. Üçüncü taraf reklam takipçileri kullanılmaz.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">5. Saklama Süreleri ve Haklarınız (KVKK / GDPR)</h2>
            <p>
              Hesap ve portföy verileriniz hesabınız aktif olduğu sürece saklanır. Hesap silme veya veri dışa aktarma talebi
              için kayıtlı e-postanızdan <strong>privacy@marketpulse.app</strong> adresine yazabilirsiniz; doğrulanmış talepler
              KVKK ve GDPR gereği en geç <strong>30 gün içinde</strong> işleme alınarak kalıcı olarak silinir (yasal fatura
              saklama yükümlülükleri hariç).
            </p>
          </section>
        </>
      ) : (
        <>
          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">1. Data Controller</h2>
            <p>
              Data Controller: <strong>[Legal Entity Name]</strong>, Registered Address: <strong>[Company Address]</strong>,
              Privacy Contact: <strong>privacy@marketpulse.app</strong>.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">2. Data Collected &amp; Legal Bases</h2>
            <p>
              We process your account email, user-entered portfolio positions, order/transfer logs, watchlists, AI Copilot chat
              threads, and billing invoice verification records. Legal bases under GDPR/KVKK: <strong>performance of a
              contract</strong> (providing your workspace), <strong>legitimate interests</strong> (security, abuse prevention,
              and diagnostics), and <strong>legal obligations</strong> (tax/accounting retention). We never collect or store
              brokerage passwords.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">3. Subprocessors &amp; International Transfers</h2>
            <p>
              We rely on the following infrastructure subprocessors: <strong>Supabase</strong> (PostgreSQL database, auth, and
              Row Level Security isolation), <strong>Vercel</strong> (application hosting and serverless functions), and{' '}
              <strong>Google Gemini API</strong> (server-side AI Copilot inference). Data may be processed in the EU or US
              under Standard Contractual Clauses (SCCs) and appropriate technical safeguards.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">4. Cookies &amp; Local Storage</h2>
            <p>
              We use strictly necessary session cookies for authentication and browser <code>localStorage</code> for UI
              preferences (theme, language, and offline cache). We do not sell personal data or deploy third-party advertising
              trackers.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">5. Retention, Account Deletion &amp; Your Rights</h2>
            <p>
              Account and portfolio records are retained while your account remains active. You may request access, export,
              correction, or permanent account deletion by emailing <strong>privacy@marketpulse.app</strong> from your registered
              email address. Verified requests are fulfilled within <strong>30 days</strong> under GDPR and KVKK (excluding
              billing records required to be retained by tax law).
            </p>
          </section>
        </>
      )}
    </LegalPageShell>
  );
}
