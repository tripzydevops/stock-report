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
      subtitleEn="How MarketPulse collects, protects, and lets you control your account and portfolio data."
      subtitleTr="MarketPulse'un hesap, portföy ve yapay zeka sohbet verilerinizi nasıl koruduğu ve haklarınız."
      activePath="/privacy"
    >
      {isTr ? (
        <>
          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">1. Toplanan Veriler</h2>
            <p>
              Hizmeti sunmak için yalnızca gerekli minimum veriyi işleriz: hesap kimlik bilgileri (e-posta adresi), kendi
              girdiğiniz portföy pozisyonları, emir/transfer kayıtları, izleme listesi ve AI Copilot sohbet geçmişiniz. Aracı
              kurum şifreleriniz veya kredi kartı numaralarınız tarafımızca saklanmaz; ödemeler PCI-DSS uyumlu ödeme
              sağlayıcımız üzerinden işlenir.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">2. Veri İzolasyonu ve Güvenlik (RLS)</h2>
            <p>
              Tüm kişisel portföy, emir ve sohbet verileriniz Supabase PostgreSQL üzerinde Satır Düzeyinde Güvenlik (Row Level
              Security — RLS) politikalarıyla korunur; yalnızca kimliği doğrulanmış hesabınız kendi kayıtlarına erişebilir.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">3. Yapay Zeka (AI Copilot) İşleme</h2>
            <p>
              AI Copilot&apos;a soru sorduğunuzda, sorunuzu yanıtlamak için ilgili portföy bağlamı güvenli sunucu tarafı API
              üzerinden Google Gemini modellerine iletilir. Kişisel portföy verileriniz başka kullanıcılarla paylaşılmaz.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">4. KVKK ve GDPR Kapsamındaki Haklarınız</h2>
            <p>
              Verilerinize erişme, düzeltme, dışa aktarma veya hesabınızı ve ilişkili tüm portföy/sohbet verilerinizi kalıcı
              olarak silme hakkına sahipsiniz. Silme veya veri talepleriniz için <strong>privacy@marketpulse.app</strong>{' '}
              adresine yazabilirsiniz.
            </p>
          </section>
        </>
      ) : (
        <>
          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">1. Information We Collect</h2>
            <p>
              We collect only the minimum data required to operate your workspace: your account email address, user-entered
              portfolio holdings, order/transfer logs, watchlists, and AI Copilot chat threads. We never store brokerage
              passwords or raw payment card numbers; billing is handled by our PCI-DSS compliant payment processor.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">2. Data Isolation &amp; Security (RLS)</h2>
            <p>
              Your portfolio, order history, and AI chat threads are stored in Supabase PostgreSQL protected by strict Row Level
              Security (RLS) policies scoped to your authenticated user ID, ensuring complete isolation between accounts.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">3. AI Copilot Data Processing</h2>
            <p>
              When you submit a query to AI Copilot, relevant portfolio context is sent securely from our server to Google Gemini
              APIs strictly to generate your response. Your personal portfolio data is never shared with other users.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">4. Your Rights (GDPR &amp; KVKK)</h2>
            <p>
              You have the right to access, export, correct, or permanently delete your account and all associated portfolio and
              chat records at any time. To submit a data request, email <strong>privacy@marketpulse.app</strong>.
            </p>
          </section>
        </>
      )}
    </LegalPageShell>
  );
}
