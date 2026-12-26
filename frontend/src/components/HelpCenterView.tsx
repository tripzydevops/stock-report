'use client';

import React, { useState, useMemo } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { TabId } from './SidebarNav';
import RegulatoryDisclaimer from './RegulatoryDisclaimer';

interface HelpCenterViewProps {
  onNavigateToTab: (tab: TabId) => void;
  onOpenSettings?: () => void;
}

type HelpCategory = 'all' | 'basics' | 'screener' | 'signals' | 'portfolio' | 'dividend' | 'quant' | 'scorecard' | 'faq';

type WalkthroughTab = 
  | 'signals'
  | 'screener'
  | 'copilot'
  | 'playbook'
  | 'journal'
  | 'calculator'
  | 'dca'
  | 'stoploss'
  | 'dividend'
  | 'tax_arbitrage'
  | 'recovery'
  | 'orb'
  | 'catalysts'
  | 'gemini'
  | 'backtest';

interface FaqItem {
  qTr: string;
  qEn: string;
  aTr: string;
  aEn: string;
  category: HelpCategory;
  tag: string;
}

export default function HelpCenterView({ onNavigateToTab, onOpenSettings }: HelpCenterViewProps) {
  const { language } = useLanguage();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<HelpCategory>('all');
  const [expandedFaq, setExpandedFaq] = useState<number | null>(0); // First FAQ open by default
  const [activeWalkthroughTab, setActiveWalkthroughTab] = useState<WalkthroughTab>('signals');

  const categories: { id: HelpCategory; labelTr: string; labelEn: string; icon: string }[] = [
    { id: 'all', labelTr: 'Tümü', labelEn: 'All Topics', icon: '🌐' },
    { id: 'basics', labelTr: 'Yeni Başlayanlar', labelEn: 'Beginner Basics', icon: '🌱' },
    { id: 'screener', labelTr: 'Tarayıcı & Karşılaştır', labelEn: 'Screener & Compare', icon: '🔍' },
    { id: 'signals', labelTr: 'Sinyaller & DCA', labelEn: 'Signals & DCA', icon: '🎯' },
    { id: 'portfolio', labelTr: 'Portföy & Hesaplama', labelEn: 'Portfolio & Sizing', icon: '💼' },
    { id: 'dividend', labelTr: 'Temettü & Arbitraj', labelEn: 'Dividends & Arbitrage', icon: '💰' },
    { id: 'quant', labelTr: 'KAP, Quant & ORB', labelEn: 'KAP, Quant & ORB', icon: '🏛️' },
    { id: 'scorecard', labelTr: 'Karneler & Toparlanma', labelEn: 'Scorecard & Recovery', icon: '📈' },
    { id: 'faq', labelTr: 'Sıkça Sorulan Sorular', labelEn: 'FAQ', icon: '❓' },
  ];

  const faqs: FaqItem[] = [
    {
      qTr: 'Elimdeki kârdaki hisseyi ne zaman satıp, düzeltme yapınca nereden geri almalıyım? (Playbook Modalı)',
      qEn: 'When should I scale out of a winning position and where should I buy it back cheaper? (Trade Playbook)',
      aTr: 'Portföy sayfasındaki her hissenin yanındaki "📋 Playbook" butonuna basarak yapay zekanın 3 kademeli planını çalıştırabilirsiniz: 1) Kademe 1 (%50 Kâr Al): Yapısal direnç bölgesinde (+%6 ila +%12) pozisyonun yarısı nakde çevrilir. 2) Başabaş Kalkanı (Breakeven Shield): Kalan %50 hissenin stop-loss seviyesi doğrudan alış maliyetine çekilerek işlem tamamen "Risksiz / Bedava" hale getirilir. 3) Geri Toplama Planı (Pullback Rebuy Zone): Kâr realize edilen nakitle hissenin Fibonacci 0.382 – 0.50 düzeltme bölgesine inmesi beklenir ve dipten daha düşük maliyetle daha çok lot toplanır. Ayrıca modal içerisindeki butondan stop seviyesini tek tıkla portföyünüze uygulayabilirsiniz.',
      aEn: 'Clicking the "📋 Playbook" button on any portfolio holding launches an autonomous 3-tier execution blueprint: 1) Scale-Out Tranche 1 (Take Profit on 50%): Bank profits at structural resistance (+6% to +12%). 2) Breakeven Shield: Instantly moves your stop-loss on the remaining 50% runner shares to your entry cost for a completely risk-free trade. 3) Pullback Rebuy Zone: Mathematical Fibonacci retracement zone (0.382–0.50) where banked cash is redeployed to re-accumulate cheaper lots without chasing tops. You can also sync the invalidation stop directly to your live portfolio with 1 click.',
      category: 'portfolio',
      tag: 'Kâr Al & Geri Topla',
    },
    {
      qTr: 'Sabah 10:00 BIST seansı açıldığında portföyümdeki hisselerin durumunu ve kırılımları nasıl takip ederim?',
      qEn: 'How do I monitor morning breakout momentum on my portfolio at 10:00 AM market open?',
      aTr: 'VektorFin seans açılışını 3 farklı kanaldan anlık olarak canlı takip eder: 1) Açılış Seansı (ORB) sayfasındaki Canlı 10:00 Seans Radarı, BIST genelinde 15 dakikalık (10:00–10:15) zirvesini kıranları ve 1.5x üzeri hacim patlamalarını listeler. 2) Üstteki "💼 Portföyüm" filtre butonu tek dokunuşla sadece elinizde tuttuğunuz varlıkları süzer. 3) Portföyüm sayfasındaki her hisse kartının yanında "10:00 Açılış" rozeti yer alır (örneğin: "⚡ 15m Zirve", "🟢 10:00: +%1.4" veya "🔴 10:00: -%0.8"). "Seansı Yenile" butonuyla TradingView seans verilerini istediğiniz an tazeleyebilirsiniz.',
      aEn: 'VektorFin tracks the market open via 3 integrated channels: 1) The Opening Direction (ORB) radar scans for stocks breaking their 15-minute high with >=1.5x volume expansion. 2) The "💼 Portföyüm" quick filter chip instantly isolates your owned portfolio holdings. 3) Portfolio cards display real-time opening direction badges (e.g., "⚡ 15m High Breakout", "🟢 10:00: +1.4%", or "🔴 10:00: -0.8%"). Tap "Seansı Yenile" anytime to fetch live intraday updates via TradingView.',
      category: 'quant',
      tag: 'Canlı 10:00 Seansı',
    },
    {
      qTr: 'Gün içi fiyatlar nasıl güncellenir ve resmi tatillerde veri doğruluğu nasıl korunur?',
      qEn: 'How are intraday prices synchronized and how is data integrity maintained across market holidays?',
      aTr: 'VektorFin veri motoru TradingView kurumsal tarayıcısı ve BIST resmi seans takvimiyle senkronize çalışır. En katı kuralımız: Sistem asla yapay / sentetik mum uydurmaz (örneğin eksik açılış veya hacim değerleri uydurma rakamlarla doldurulmaz, piyasa gerçeği olarak null korunur). 2025–2027 resmi BIST tatilleri (Ramazan, Kurban, 29 Ekim vb.) sistemde tanımlıdır; piyasa kapalıyken geçmiş seans tarihleri otomatik geri çekilir ve yanlış kapanış sinyalleri üretilmez.',
      aEn: 'The market data pipeline is synchronized with TradingView scanners and official BIST calendar rules. Our strictest architecture guideline: The system never fabricates synthetic OHLC values (missing volume or bars remain genuine nulls rather than fabricated numbers). Official BIST market holidays (2025–2027) are embedded into the engine to automatically roll back session dates during closures, preventing false breakout triggers or distorted indicators.',
      category: 'basics',
      tag: 'Veri Güvenilirliği',
    },
    {
      qTr: 'KAP Bildirimleri aramasında Vektör Semantik Arama (pgvector) nasıl çalışır?',
      qEn: 'How does Vector Semantic Search (pgvector) work in the KAP Catalyst Feed?',
      aTr: 'KAP sekmesinde arama yaptığınızda arama kutusu iki farklı yapay zeka modunda çalışır: 1) Vektör Arama (pgvector): Arama teriminizin kelime kelime eşleşmesi gerekmez; cümlenizin anlamsal özünü (embedding) çıkararak "ihale kazanımı", "temettü onayı", "fabrika yatırımı" veya "hisse geri alımı" ile ilgili tüm açıklamaları kavramsal benzerliğe göre listeler. 2) Metin Arama: Belirli bir hisse kodu (örn: THYAO) veya tam kelimeleri hızla tarar. Ayrıca yapay zeka etki puanları güvenilir olmayan şablonlar (örn. sabit 7.5) yerine şeffaf ve ölçülebilir şekilde sunulur.',
      aEn: 'The KAP Catalyst Feed operates with dual-mode search intelligence: 1) Vector Semantic Search (pgvector): Rather than looking for rigid keywords, it understands the conceptual meaning of your query using embeddings to surface relevant disclosures on contract tenders, dividend authorizations, CAPEX expansions, or share buybacks. 2) Keyword Text Search: Rapidly filters exact ticker symbols or legal disclosures. Furthermore, catalyst impact scores reflect authentic model estimations rather than synthetic placeholder defaults.',
      category: 'quant',
      tag: 'KAP & Vektör Arama',
    },
    {
      qTr: 'Hisselerim %10 - %20 düştü, ne yapmalıyım? Panik yapmalı mıyım?',
      qEn: 'My stocks are down 10% - 20%, what should I do? Should I panic?',
      aTr: 'Kesinlikle panik yapıp dip seviyeden satış yapmayın! BIST 100 endeksi düzeltme rejimindeyken en kaliteli şirketler (TURSG, ISMEN, AKBNK) bile düşebilir. Eğer hisseniz yüksek temettü ödeyen kârlı bir şirketse, fiyat düşüşü temettü verimini artırır (%8.55 verim gibi). Bu dönemlerde tek seferde alım yapmak yerine nakdinizi 3 parçaya bölüp kademeli alım (DCA) yaparak maliyetinizi hızla aşağı çekin. Ancak stop seviyesini aşmış kısa vadeli (Swing) hisselerde inatlaşmamalı, disiplinli olunmalıdır.',
      aEn: 'Never panic sell at the market bottom! When the BIST 100 index enters a correction regime, even the strongest fundamental compounders (TURSG, ISMEN, AKBNK) experience pullbacks. If your stock is a cash-flow-rich dividend payer, price dips push dividend yields higher (e.g., above 8.5%). Divide your capital into 3 tranches and accumulate via DCA to rapidly reduce your average cost. For short-term swing setups whose stop loss was breached, exit with discipline instead of bagholding.',
      category: 'basics',
      tag: 'Risk & Psikoloji',
    },
    {
      qTr: 'Kademeli Alım (DCA - Dollar Cost Averaging) nasıl çalışır?',
      qEn: 'How does Staggered Accumulation (DCA) work in practice?',
      aTr: 'DCA, elinizdeki nakdin tamamını tek bir fiyattan yatırmak yerine zamana ve fiyat seviyelerine yayarak ortalama maliyetinizi düşürme yöntemidir. Örneğin ₺30,000 bütçeniz varsa: 1. Kademe: ₺32.60 fiyattan ₺10,000 alım, 2. Kademe: Fiyat ₺31.08\'e indiğinde ₺10,000 alım, 3. Kademe: Fiyat ₺28.78 desteğine geldiğinde ₺10,000 alım. Sonuçta ortalama maliyetiniz ₺30.15 seviyesine iner ve hisse ₺31\'e ulaştığında kâra geçersiniz.',
      aEn: 'DCA is the practice of splitting capital across multiple price levels instead of going all-in at one price. For instance, with a ₺30,000 allocation: Tranche 1: ₺10,000 at ₺32.60, Tranche 2: ₺10,000 at ₺31.08 on a dip, Tranche 3: ₺10,000 at ₺28.78 deep support. Your resulting average cost drops to ₺30.15, meaning you turn profitable as soon as the stock recovers to ₺31.',
      category: 'signals',
      tag: 'DCA Stratejisi',
    },
    {
      qTr: 'Sinyallerdeki "Giriş", "Hedef" ve "Zarar Kes (Stop-Loss)" ne anlama gelir?',
      qEn: 'What do "Entry", "Target", and "Stop-Loss" mean in the Trade Cards?',
      aTr: 'Giriş (Entry): Algoritmaların matematiksel olarak yüksek olasılıklı gördüğü ideal alım seviyesidir. Hedef (Target 1 & 2): Kâr realizasyonu yapılacak teknik direnç seviyeleridir. Zarar Kes (Stop-Loss): Eğer piyasa aleyhinize dönerse maksimum katlanabileceğiniz zararı sınırlayan güvenlik kalkanıdır. Fiyat stop seviyesini kırarsa sistem sizi korumak için pozisyonu kapatmanızı tavsiye eder.',
      aEn: 'Entry: The statistically optimal price level where algorithmic edge is confirmed. Target (1 & 2): Technical resistance zones where taking profit is recommended. Stop-Loss: The protective invalidation level that caps your maximum downside risk. If the price closes below the stop level, capital preservation dictates closing the trade.',
      category: 'signals',
      tag: 'Sinyal Mantığı',
    },
    {
      qTr: 'Sinyal kartlarındaki "Neden Tetiklendi?" ve "Geçersizlik Kuralı" ne anlama gelir?',
      qEn: 'What do "Why It Fired" and "Invalidation Rule" mean on the Trade Cards?',
      aTr: 'VektorFin "kara kutu" (black-box) yapay zeka çalıştırmaz. Bir sinyal üretildiğinde, karşılanan tüm nicel kurallar (örneğin: EMA20 geri kazanımı, 20 günlük zirveden %4 düzeltme, 1.8x hacim patlaması, mum kapanışının üst %35 bantta olması) şeffaf bir kontrol listesi olarak "Neden Tetiklendi?" kutusunda listelenir. "Geçersizlik Kuralı" (Invalidation Rule) ise stratejinin teknik tezinin hangi kesin piyasa olayında çökeceğini belirtir (örneğin: \'Kapanışın EMA20 altında kalması veya breakout mumunun dip seviyesinin kırılması tezi bozar\'). Bu, stop-loss tetiklenmeden önce bile tezi çürüyen işlemlerden erken çıkış disiplini kazandırır.',
      aEn: 'VektorFin never operates as an opaque black box. When a signal fires, every quantitative parameter satisfied (e.g. EMA20 reclaim, pullback 4.2% off 20-day high, 1.8x volume surge, closing in upper 35% of daily range) is explicitly itemized in the "Why It Fired" checklist. The "Invalidation Rule" dictates the exact price or structural condition that invalidates the underlying trade thesis (e.g., \'Daily close below EMA20 cancels the breakout setup\'). This instills disciplined execution, allowing traders to exit invalidated positions even before a hard stop is tagged.',
      category: 'signals',
      tag: 'Şeffaf Algoritma',
    },
    {
      qTr: 'Sinyal kartlarındaki "Posizyon Hesapla" butonu nasıl çalışır ve riskimi nasıl yönetir?',
      qEn: 'How does the "Position Calculator" button work and manage my risk?',
      aTr: 'Sinyal kartlarındaki "Posizyon Hesapla" butonuna bastığınızda etkileşimli Posizyon Büyüklüğü Hesaplama Modalı açılır. Toplam portföy bakiyenizi ve işlem başına göze aldığınız maksimum risk yüzdesini (örn. %1 veya %2) girdiğinizde, hissenin Giriş Fiyatı ve Stop-Loss mesafesini otomatik kullanarak alabileceğiniz maksimum lot miktarını ve sermaye tahsisini hesaplar. Bu sayede hiçbir işlemde hesabınızı tehlikeye atacak aşırı lot almaz, matematiksel sermaye yönetimini korursunuz.',
      aEn: 'Clicking "Posizyon Hesapla" on any signal card launches the interactive Position Sizing Modal. By entering your total portfolio balance and chosen risk-per-trade tolerance (e.g., 1% or 2%), the calculator combines the setup\'s Entry Price and Stop-Loss distance to compute the exact maximum share quantity and capital allocation. This enforces rigorous risk budgeting, preventing emotional over-allocation on any single trade.',
      category: 'portfolio',
      tag: 'Risk Yönetimi',
    },
    {
      qTr: 'Yapay Zeka Analizi ve İşlem Planı ("YZ Analiz & Planı") tek modalda nasıl birleştirildi?',
      qEn: 'How was the AI Analysis and Trade Plan consolidated into the unified modal?',
      aTr: 'Kullanıcı deneyimini sadeleştirmek ve kartlardaki görsel kalabalığı önlemek amacıyla, önceden dağınık olan analiz akordeonu ve yardımcı pilot tek bir profesyonel modalda ("💡 YZ Analiz & Planı") birleştirilmiştir. Kart üzerindeki butona tıklandığında: 1) Hızlı Bakış (Giriş, stop, hedefler, güven puanı), 2) YZ Kurulumu & Planı (Neden tetiklendi, geçersizlik, risk metrikleri), 3) KAP & Piyasa (Şirket açıklamaları, endeks rejimi, göreceli güç), 4) AI Asistanı sekmeleri altında tüm kurumsal bilgiye tek pencereden erişebilirsiniz.',
      aEn: 'To streamline user experience and remove card clutter, the previous inline analysis accordion and co-pilot view have been unified into a single comprehensive blueprint modal ("💡 YZ Analiz & Planı"). Clicking the button gives instant access to: 1) Brief Summary (Entry, stop, targets, confidence stars), 2) Technical Setup & Plan (Why it fired checklist, invalidation rule, risk sizing), 3) KAP & Market Context (Corporate disclosures, index regime, relative strength), and 4) AI Assistant tab for deep multi-turn scenario analysis.',
      category: 'signals',
      tag: 'Birleşik YZ Modalı',
    },
    {
      qTr: 'Temettü dağıtımında (Ex-Date) hisseyi satıp temettü sonrası geri almak mantıklı mı? (Stopaj & Fiyat Düzeltmesi)',
      qEn: 'Is selling before the ex-date and rebuying post-distribution a viable tax arbitrage strategy?',
      aTr: 'Borsa İstanbul kurallarına göre, temettü dağıtım günü (Ex-Date) hisse senedinin referans açılış fiyatı dağıtılan Brüt Temettü tutarı kadar doğrudan düşürülür. Ancak bireysel yatırımcılar temettü üzerinden %10 stopaj (gelir vergisi kesintisi) öderken, BIST hisse alım-satım kârında %0 vergi uygulanır (ve komisyonsuz aracı kurumlarda işlem maliyeti sıfırdır). Dolayısıyla hisseyi temettüye taşıyan yatırımcı brüt düşüş yaşayıp net temettü alarak %10 vergi kaybına uğrar. Ex-date öncesi satıp ex-date günü düzeltilmiş fiyattan geri alan yatırımcı ise bu %10 stopaj kaybını cebinde tutabilir. Sistem bu senaryoyu Temettü ve Portföy sayfalarında simüle ederek en kârlı kararı vermenizi sağlar.',
      aEn: 'On Borsa Istanbul, the reference opening price on the ex-dividend date automatically drops by the exact Gross Dividend per Share (DPS). However, individual Turkish tax residents pay a 10% withholding tax (stopaj) on dividends, while capital gains on BIST equities are subject to 0% tax (with 0% commission on zero-fee brokers). Consequently, holding through ex-date incurs a 10% tax leakage between the gross price drop and net cash received. Selling cum-dividend and rebuying on the ex-date allows disciplined investors to eliminate this 10% dividend tax friction. VektorFin simulates this scenario directly in the Dividend & Portfolio views.',
      category: 'dividend',
      tag: 'Vergi Arbitrajı',
    },
    {
      qTr: 'İşlem Sonrası Toparlanma Takibi (Post-Exit Recovery Tracking) nedir ve geriye dönük testleri bozar mı?',
      qEn: 'What is Post-Exit Recovery Tracking and does it compromise historical backtest integrity?',
      aTr: 'Günlük pipeline\'ın 10. adımında çalışan Post-Exit Recovery Tracking modülü, stop seviyesi tetiklenmiş veya vadesi dolmuş kapalı işlemleri 5, 10 ve 20 bar boyunca gözlemler. Amacı; hissenin sonradan Hedef 1\'e ulaşıp ulaşmadığını veya yeni bir 20 günlük zirve yapıp yapmadığını tespit etmektir. En kritik kural: Bu takip kesinlikle geçmiş geriye dönük test (backtest) defterini DEĞİŞTİRMEZ veya kazandı/kaybetti kayıtlarını tahrif etmez! Sadece stop mesafelerinin kurumsal likidite avlarına karşı çok dar olup olmadığını inceleyen bağımsız bir denetim ve optimizasyon katmanıdır.',
      aEn: 'Operating in Step 10 of the daily pipeline, Post-Exit Recovery Tracking observes closed or stopped-out setups across subsequent 5, 10, and 20 trading sessions. It measures whether the asset subsequently rebounded to Target 1, Target 2, or set fresh 20-day highs. Crucially, this tracker NEVER mutates or overrides historical backtest ledger records. It functions strictly as an independent audit and diagnostic layer to evaluate whether stop-losses were placed too tightly against institutional liquidity sweeps.',
      category: 'scorecard',
      tag: 'Toparlanma Takibi',
    },
    {
      qTr: 'Sabah Açılış Seansı (ORB - Opening Range Breakout) tarayıcısı nedir ve nasıl kullanılır?',
      qEn: 'What is the Opening Range Breakout (ORB) Scanner and how should it be traded?',
      aTr: 'ORB tarayıcısı, BIST seansı açıldıktan sonraki ilk 15 dakikalık (10:00 - 10:15) fiyat hareketinin en yüksek ve en düşük seviyelerini referans alır. Fiyat bu 15 dakikalık tavanı 20 günlük ortalama açılış hacminin en az 1.5 katı üzerinde bir hacimle yukarı kırdığında ve pozitif gap ile desteklendiğinde gün içi güçlü bir yön kırılımı sinyali üretir. Açılış Seansı sekmesinden anlık taranan hisseleri ve yön tahminlerini takip edebilirsiniz.',
      aEn: 'The ORB scanner benchmarks the high and low range established in the opening 15 minutes of the trading session (10:00–10:15 BIST / 09:30–09:45 US). When an asset breaks above its 15-minute high on >= 1.5x opening volume surge with a positive opening gap, it signals strong institutional continuation. Track live scans and directional probabilities under the Opening Direction (ORB) tab.',
      category: 'quant',
      tag: 'Açılış Seansı (ORB)',
    },
    {
      qTr: 'Strateji Karnesi (Scorecard) sayfası nedir ve metrikler nasıl yorumlanmalıdır?',
      qEn: 'What is the Strategy Scorecard view and how should its metrics be interpreted?',
      aTr: 'Strateji Karnesi, sistemde kayıtlı 1,173\'ten fazla geçmiş işlemin şeffaf denetim defteridir. Her strateji için: Kazanma Oranı (% Win Rate), Kâr Faktörü (Profit Factor: Toplam Kâr / Toplam Zarar), Sharpe Oranı (Risk düzeltilmiş getiri kalitesi), Maksimum Kayıp (Max Drawdown) ve Ortalama Elde Tutma Süresi listelenir. Ayrıca sağ üstteki filtrelerle strateji veya pazar (BIST / US) bazında filtreleme yapabilir, denetim kaydını Excel olarak indirebilirsiniz.',
      aEn: 'The Strategy Scorecard serves as an immutable public audit ledger of over 1,173 historical trade setups. For each active strategy, it reports: Win Rate %, Profit Factor (Gross Profits / Gross Losses), Sharpe Ratio (risk-adjusted return efficiency), Maximum Drawdown, and Average Holding Days. Use the top filters to analyze metrics by strategy or exchange (BIST vs US) or export the audit log to Excel.',
      category: 'scorecard',
      tag: 'Strateji Karnesi',
    },
    {
      qTr: 'Mobil cihazlarda canlı senkronizasyon ve gezinme nasıl yapılır?',
      qEn: 'How does live synchronization and navigation work on mobile devices?',
      aTr: 'VektorFin tamamen mobil öncelikli (mobile-first) tasarlanmıştır. Telefonunuzda sol üstteki hamburger menüsüne dokunarak 9 sekmenin tamamına erişebilir, alt kısımda tek dokunuşla "Verileri Şimdi Senkronize Et" butonunu çalıştırabilirsiniz. Ayrıca başlık alanındaki canlı senkronizasyon ikonuna dokunarak son dakika fiyatlarını ve KAP bildirimlerini anında güncelleyebilirsiniz.',
      aEn: 'VektorFin is engineered with a strict mobile-first architecture. On smartphones, tap the top-left hamburger menu to access all 9 navigation modules and trigger the quick "Verileri Şimdi Senkronize Et" sync card. Alternatively, tap the sync icon in the top header to refresh real-time prices and KAP announcements on demand.',
      category: 'basics',
      tag: 'Mobil Kullanım',
    },
    {
      qTr: 'BIST ve ABD (US) hisseleri için sinyal ve risk kuralları neden farklıdır?',
      qEn: 'Why do BIST and US (Midas) stocks use different signal and risk parameters?',
      aTr: 'BIST ve ABD borsaları tamamen farklı mikro-yapılara sahiptir. BIST\'te günlük %10 taban/tavan marj limitleri ve devre kesici (circuit breaker) rejimleri bulunur; bu sebeple stop-loss seviyeleri taban kilidi riskini önleyecek şekilde dinamik ATR tamponlarıyla (örn. %4-%6) korunur ve kâr hedefleri tavan sınırlarına göre optimize edilir. ABD hisselerinde ise marj sınırı yoktur, yüksek likidite ve bilanço/kazanç (earnings) gap riskleri mevcuttur; bu nedenle momentum kırılımları daha agresif trend sürerken (runner hedefleri daha geniş), bilanço dönemlerinde hacim ve gap filtreleri daha sıkı tutulur.',
      aEn: 'BIST and US exchanges operate under fundamentally distinct market dynamics. BIST enforces daily +/-10% circuit breaker price bands; consequently, stop losses use dynamic ATR buffers (typically 4%–6%) to guard against lock-limit traps, and profit targets respect daily price caps. Conversely, US equities trade without daily circuit breaker limits, presenting massive liquidity but high earnings gap volatility. US momentum algorithms therefore allow wider trend runners (+2.25R to +3.5R) while applying stringent volume thresholds and earnings date filters.',
      category: 'signals',
      tag: 'Piyasa Dinamikleri',
    },
    {
      qTr: 'Hangi stratejiler BIST ve ABD için aktif, hangileri neden devre dışı bırakıldı?',
      qEn: 'Which strategies are active for BIST vs. US, and why were some retired?',
      aTr: '5 yıllık nicel geriye dönük test (backtest) sonuçlarımıza göre piyasa bazlı filtreleme uygulanmıştır: 1) BIST için: Momentum Breakout (+%797 getiri, 1.69 Sharpe) ve Pullback Reclaim (+%579 getiri, 1.70 Sharpe) ana motorlardır. Ayrıca VCP, Squeeze, AVWAP, Likidite Avı ve High Tight Flag devrededir. Zayıf kalan Göreceli Güç (RS) devreden çıkarılmıştır. 2) ABD (US) için: Pullback Reclaim (+%36 getiri, sadece -%14.2 Max DD), Likidite Avı (+%21.7 getiri), Connors RSI-2 ve Minervini VCP devrededir. ABD büyük ölçekli hisselerinde çok fazla sahte kırılım (whipsaw) üreten Momentum Breakout (-%5.2) ve Squeeze (-%3.6) ABD taramasından kaldırılmıştır.',
      aEn: 'Based on our empirical 5-year simulation, each market uses a strictly verified strategy whitelist: 1) For BIST: Momentum Breakout (+797% return, 1.69 Sharpe) and Pullback Reclaim (+579%, 1.70 Sharpe) lead the alpha engine, supported by VCP, Squeeze, AVWAP, Liquidity Sweeps, and High Tight Flags. Underperforming RS Leaders was retired. 2) For US: Pullback Reclaim (+36.2% return, only -14.2% Max DD), Liquidity Sweeps (+21.7%), Connors RSI-2, and Minervini VCP are active. Daily breakouts (-5.2%) and Squeezes (-3.6%) were retired for US equities due to excessive institutional false breakouts.',
      category: 'signals',
      tag: 'Backtest & Whitelist',
    },
    {
      qTr: 'Minervini VCP ve High Tight Flag stratejileri nedir ve nasıl çalışır?',
      qEn: 'What are Minervini VCP and High Tight Flag strategies, and how do they work?',
      aTr: '1) Minervini VCP (Volatility Contraction Pattern - Oynaklık Daralma Kalıbı): Mark Minervini\'nin ABD Şampiyonu stratejisidir. Fiyatın dalgalanması birbirini takip eden dalgalarda giderek daralır (örneğin: önce -%15, sonra -%8, en son -%3). Hacim kurur (VDU) ve dar pivot kırıldığında çok sıkı (%3-%5) stopla 1:3+ kâr hedeflenir. 2) High Tight Flag (Yüksek Dar Bayrak): William O\'Neil ve Dan Zanger\'ın patlayıcı modelidir; hisse 40 barda en az +%60 yükselir, ardından 10 barda %20\'den daha sığ bir bayrakta konsolide olup hacim patlamasıyla yeni zirveye kırılır. BIST\'te %66.7 kazanma oranı ve 2.89 kâr faktörü üretmiştir.',
      aEn: '1) Minervini VCP (Volatility Contraction Pattern): Developed by US Investing Champion Mark Minervini. Price volatility contracts through consecutive waves (e.g. -15% -> -8% -> -3%) while volume dries up, triggering on a tight pivot break with minimal 3-5% risk and 1:3+ reward. 2) High Tight Flag (HTF): Created by William O\'Neil and Dan Zanger; stock surges >= 60% over 40 bars, consolidates tightly (<20% depth) over 10 bars, and breaks out on heavy volume. It demonstrated a 66.7% win rate and 2.89 profit factor on BIST.',
      category: 'quant',
      tag: 'Top Trader Stratejileri',
    },
    {
      qTr: 'Kademeli Çıkış Planı (Hedef 1 ve Hedef 2 Koşucu) nasıl uygulanır?',
      qEn: 'How should Multi-Tier Targets (Target 1 & Target 2 Runner) be executed?',
      aTr: 'Profesyonel risk yönetiminde tüm pozisyonu tek bir fiyattan satmak yerine kademeli kâr realizasyonu (scale-out) uygulanır. VektorFin her sinyal için 2 kademeli hedef belirler: 1) Hedef 1 (+1.25R): Pozisyonun %50\'si bu seviyede nakde çevrilerek ilk kâr kilitlenir ve kalan hisselerin stop-loss seviyesi giriş maliyetine (Breakeven) çekilerek işlem tamamen risksiz hale getirilir. 2) Hedef 2 (+2.25R Koşucu / Runner): Kalan %50 hisse ile büyük trend dalgası sürülür. Ayrıca swing işlemleri için T0 (+%3) hızlı kâr alma seviyesi gün içi koruma sunar.',
      aEn: 'Institutional risk management avoids all-or-nothing exits by scaling out across multiple targets. VektorFin provides a structured multi-tier blueprint: 1) Target 1 (+1.25R): Sell 50% of the position to secure banked profit, immediately moving your stop-loss on the remaining shares to Breakeven (entry price) for a risk-free trade. 2) Target 2 (+2.25R Runner): The remaining 50% rides the larger macro trend expansion. For short-term swings, a T0 (+3%) quick profit target provides intra-week profit acceleration.',
      category: 'signals',
      tag: 'Kademeli Çıkış',
    },
    {
      qTr: 'Güvenli Mod (Turmoil Guard) nedir ve neden açmalıyım?',
      qEn: 'What is Turmoil Guard and why should I enable it?',
      aTr: 'Piyasa genelinde sert satış dalgası veya düzeltme olduğunda (BIST Rejimi: Bearish), "Aşırı Satım / Ortalamaya Dönüş (Mean Reversion)" sinyalleri "düşen bıçak" tuzağı yaratabilir. Güvenli Mod açıkken, algoritma bu tehlikeli dip arayışlarını gizler ve sadece güçlü trend düzeltmelerini ve kurumsal nakit akışına sahip temettü liderlerini listeler.',
      aEn: 'During broad index sell-offs (Bearish Regime), catching falling knives via Mean Reversion can be treacherous. Turmoil Guard suppresses knife-catching setups and only surfaces resilient 50 EMA trend pullbacks and cash-generative dividend compounders.',
      category: 'signals',
      tag: 'Risk Kalkanı',
    },
    {
      qTr: 'Temettü Kartopu (DRIP) Projeksiyonu nedir?',
      qEn: 'What is the Dividend Snowball (DRIP) Forecast?',
      aTr: 'DRIP (Dividend Reinvestment Plan), şirketinizin hesabınıza yatırdığı nakit temettüyü harcamak yerine tekrar aynı hisseden almak için kullanmanızdır. İlk yıllarda küçük görünen temettüler (örneğin aylık ₺100), 5. ve 10. yıllarda katlanarak maaşınızı geçen dev bir pasif gelir kartopuna dönüşür.',
      aEn: 'DRIP (Dividend Reinvestment Plan) is the disciplined compounding process of reinvesting dividend payouts into purchasing more shares. While initial payouts may seem modest (e.g. ₺100/mo), compounding over 5 to 10 years turns this into a substantial passive income snowball that can cover your living expenses.',
      category: 'dividend',
      tag: 'Bileşik Getiri',
    },
    {
      qTr: 'AI Danışmanına herhangi bir sektör ve hisse hakkında nasıl soru sorabilirim?',
      qEn: 'How do I query the AI Advisor about any sector or stock?',
      aTr: 'Temettü sayfamızdaki "AI Danışmanı" modülüne örneğin: "Enerji sektöründe en yüksek temettü veren hisseler hangileri?" veya "ISMEN vs TURSG kıyasla" yazabilirsiniz. Sistem dahili 20+ sektör kurallarıyla yanıt verir. Dilerseniz Ayarlar panelinden kendi ücretsiz Google Gemini API anahtarınızı girerek canlı LLM akıl yürütmesini de etkinleştirebilirsiniz.',
      aEn: 'In the Dividend tab, open the "AI Advisor" chat and ask queries like: "Which energy sector stocks yield the highest dividends?" or "Compare ISMEN vs TURSG". The system leverages comprehensive sector intelligence. You can also connect your free Google Gemini API key in Settings for live web-scale LLM reasoning.',
      category: 'dividend',
      tag: 'AI & Gemini',
    },
    {
      qTr: 'KAP Bildirimleri nasıl çalışır ve hisseleri nasıl etkiler?',
      qEn: 'How do KAP Filings work and how do they impact stock prices?',
      aTr: 'VektorFin KAP motoru Kamuyu Aydınlatma Platformu\'nu canlı olarak tarar. Şirketlerin pay geri alımları (Hisse fiyatını yukarı destekleyen en güçlü pozitif sinyal), yüksek tutarlı yeni iş sözleşmeleri ve kâr payı dağıtım kararlarını yapay zeka ile anında sınıflandırıp bildirim olarak sunar.',
      aEn: 'The KAP engine monitors official disclosures in real time. Share buybacks (one of the strongest institutional price catalysts), massive new contract wins, and dividend distribution votes are classified via AI sentiment to give you immediate execution advantage.',
      category: 'quant',
      tag: 'KAP Haberleri',
    },
    {
      qTr: 'USD ve TRY varlıklarım portföyümde nasıl hesaplanır?',
      qEn: 'How are USD and TRY holdings calculated in my portfolio?',
      aTr: 'VektorFin çift para birimli entegre portföy defterine sahiptir. ABD hisseleriniz (Midas / US) canlı TCMB / serbest piyasa USD/TRY kuruyla anlık olarak TL\'ye dönüştürülür. İsterseniz portföy sayfasındaki "TRY / USD" butonuyla tüm portföyünüzü tek dokunuşla dolar veya lira bazında görüntüleyebilirsiniz.',
      aEn: 'VektorFin supports seamless multi-currency accounting. Your US holdings are converted to TRY using live exchange rates. Use the "TRY / USD" toggle in the Portfolio header to view your entire net worth denominated in either currency with 1 tap.',
      category: 'portfolio',
      tag: 'Döviz & Kurlar',
    },
    {
      qTr: 'Tarayıcı (Screener) 0–10 Bileşik Skor ve 3 Bölgeli Değerleme Göstergesi nasıl hesaplanır?',
      qEn: 'How are the Screener 0–10 Composite Score and 3-Zone Valuation Gauge calculated?',
      aTr: 'Her hisse 3 temel sütun üzerinden 0–10 puan alır: %40 Büyüme (gelir/kâr büyümesi), %35 Finansal Güç (kâr marjı, ROE, Borç/Özsermaye) ve %25 Değerleme (F/K ve analist hedef getirisi). BIST hisseleri Türkiye enflasyonuna göre uyarlanmış eşiklerle, ABD hisseleri ise ABD piyasa standartlarıyla puanlanır. Değerleme Göstergesi tablo ile birebir uyumlu 3 bölge kullanır: İskontolu (≥ 7.0), Adil Değer (4.0–6.9) ve Pahalı / Gerilmiş (< 4.0). "Score | Raw" geçişiyle ham finansal oranları anında görebilirsiniz.',
      aEn: 'Every stock is scored 0–10 across three pillars: 40% Growth (revenue/earnings momentum), 35% Financial Strength (margins, ROE, Debt/Equity), and 25% Valuation (P/E and analyst target upside). BIST equities use inflation-adjusted thresholds while US stocks use US market bounds. The Valuation Gauge matches the table\'s 3 bands: Discounted (≥ 7.0), Fair Value (4.0–6.9), and Stretched (< 4.0). Toggle "Score | Raw" anytime to inspect raw financial ratios.',
      category: 'screener',
      tag: 'Screener & Skor',
    },
    {
      qTr: '2 Sütunlu Hisse Analiz Modalı, 5 Yıllık Adil Değer Tahmincisi ve Boğa/Ayı Tartışması nedir?',
      qEn: 'What is inside the 2-Column Stock Insights Modal, 5Y Fair-Value Estimator & Bull/Bear Debate?',
      aTr: 'Tarayıcıda herhangi bir hisseye tıkladığınızda sol sütunda etkileşimli fiyat grafiği (1A–YTD + 200 EMA) ve temel oranlar; sağ sütunda ise 3 Bölgeli Değerleme Göstergesi, Otomatik Risk Bayrakları (eksik verisi olan hisselerde "Yetersiz Veri" uyarısıyla), Strateji Uyumu (X/Y %), Boğa vs. Ayı Tartışması + Risk Yöneticisi Vetosu ve En Yüksek Puanlı Sektör Rakipleri açılır. Etkileşimli 5 Yıllık Adil Değer Tahmincisi ile Büyüme, Çıkış F/K ve İskonto Oranı kaydırıcılarını değiştirerek kendi değerleme senaryonuzu anında test edebilirsiniz.',
      aEn: 'Clicking any ticker in the Screener opens a 2-column research workspace: the left column shows an interactive price chart (1M–YTD + 200 EMA) and key fundamentals, while the right column displays the 3-Zone Valuation Gauge, Automated Risk Flags (explicitly marking "Insufficient data" when inputs are missing), Strategy Match (X/Y %), Bull vs. Bear Debate + Risk Manager Veto, and Top-Rated Sector Peers. Use the interactive 5Y Fair-Value Estimator sliders (Growth, Exit P/E, Discount Rate) to stress-test your own valuation assumptions.',
      category: 'screener',
      tag: 'Analiz Modalı',
    },
    {
      qTr: 'REITs & BDCs sekmesi, 2–4 Hisse Karşılaştırma ve Hacim Oranı (Vol Ratio) nasıl kullanılır?',
      qEn: 'How do I use the REITs & BDCs tab, 2–4 Asset Compare, and Volume Ratio (Vol Ratio)?',
      aTr: 'REITs & BDCs sekmesi O, VICI, ARCC, MAIN, OBDC, TRIN gibi yüksek temettülü gayrimenkul ve iş geliştirme şirketlerini tek yerde toplar (BDC\'lerde Fiyat/NAV ve temettü sürdürülebilirliğini kontrol edin). Tarayıcıda 2 ila 4 hisseyi işaretleyip "Karşılaştır"a bastığınızda aynı başlangıç tarihine 0%\'dan hizalanmış getiri grafiği ve benzer varlık sınıfları arasında ★ kazanan rozetleri görürsünüz. Hacim Oranı (Vol Ratio), son işlem hacminin 20 günlük ortalamaya oranıdır: ≥ 1.3x kurumsal teyitli güçlü katılımı, < 0.7x ise zayıf/hacimsiz hareketi gösterir.',
      aEn: 'The REITs & BDCs tab groups income-focused REITs and Business Development Companies (such as O, VICI, ARCC, MAIN, OBDC, TRIN) in one view. Select 2 to 4 tickers and click "Compare" for a date-aligned 0%-indexed return chart and like-for-like ★ winner badges. Volume Ratio (Vol Ratio) compares the latest session volume to its 20-day average: ≥ 1.3x confirms institutional participation, while < 0.7x warns of a low-conviction move.',
      category: 'screener',
      tag: 'Karşılaştırma & Hacim',
    },
    {
      qTr: 'Sinyal Oluşma Tarihi, Maksimum Çıkış Tarihi ve tekrarlayan sinyallerde ne yapmalıyım?',
      qEn: 'What do Signal Placed Date, Max Exit Date, and repeat signals mean?',
      aTr: 'Her sinyal kartında artık "📅 Oluşma" (sinyalin tetiklendiği tarih) ve "⏳ Maks. Çıkış (X gün kaldı)" (stratejinin maksimum elde tutma süresine göre planlı çıkış tarihi) yer alır. Aynı hisse 2. veya 3. gün üst üste sinyal üretirse bu bir "Teyit Sinyali"dir (kurulumun hâlâ geçerli olduğunu gösterir) — zaten tam pozisyon aldıysanız aynı işleme tekrar girmeyin. Sadece ilk girişte yarım lot aldıysanız veya fiyat destek/EMA20\'ye sağlıklı geri çekilme yaptıysa ve Vol Ratio ≥ 1.3x ise ekleme değerlendirilebilir.',
      aEn: 'Every signal card displays "📅 Placed" (when the setup triggered) and "⏳ Max Exit (Xd left)" (the planned time-stop based on the strategy\'s holding window). If the same ticker fires again on Day 2 or Day 3, treat it as a confirmation that the setup remains valid — do not blindly double-enter if you already hold a full position. Only add if you scaled in partially or after a clean pullback with strong volume confirmation (Vol Ratio ≥ 1.3x).',
      category: 'signals',
      tag: 'Sinyal Zamanlaması',
    },
    {
      qTr: 'İşlem Günlüğü (Trading Journal) ve Strateji Sepetleri (Swing / Core / Dividend) ne işe yarar?',
      qEn: 'How do the Trading Journal and Strategy Buckets (Swing / Core / Dividend) work?',
      aTr: 'Portföy sayfasının üstündeki İşlem Günlüğü kartı kapalı satış işlemlerinizin gerçekleşen kâr/zararını, kazanma oranını (Win Rate) ve stop-loss girilmemiş "Swing" pozisyonları için otomatik uyarıları gösterir. Her açık pozisyonu tek tıkla 3 sepetten birine etiketleyebilirsiniz: Swing (kısa vadeli, kesin stop-loss zorunlu), Core (uzun vadeli büyüme / kademeli DCA) veya Dividend (temettü nakit akışı, düşüşlerde elde tutulur). Bu ayrım, kısa vadeli bir trade\'in yanlışlıkla zararda uzun vadeli yatırıma dönüşmesini önler.',
      aEn: 'The Trading Journal card above your Portfolio tracks closed sells, realized P&L, win rate, and flags any "Swing" position missing a stop-loss. Tag each open holding into one of 3 buckets with 1 click: Swing (short-term trade with strict stop discipline), Core (long-term compounder / planned DCA), or Dividend (income holding built to hold through dips). Tagging at entry stops losing swing trades from quietly turning into unplanned long-term holds.',
      category: 'portfolio',
      tag: 'Günlük & Sepetler',
    },
    {
      qTr: 'AI Copilot v2 hangi canlı verilerimi görür ve sohbet geçmişim nasıl saklanır?',
      qEn: 'What live data can AI Copilot v2 see, and how is my chat history saved?',
      aTr: 'AI Copilot v2 sunucu tarafında yönetilen Gemini 3.1/3.5 akışıyla çalışır ve hesabınıza özel RLS korumalı canlı verileri okur: açık pozisyonlarınız (güncel fiyat, K/Z, RSI, EMA200, skor), kapalı işlemleriniz, tahmini nakit bakiyeniz (transferler + gerçekleşen emirler), piyasa rejimi, bahsettiğiniz hisselerin Screener temel verileri ve önümüzdeki 60 günlük temettü takvimi. Sohbetleriniz bulutta senkronize edilir ("💬" butonuyla sohbetler arası geçiş yapabilir, yeniden adlandırabilir veya silebilirsiniz). Yanıt ortasında "Durdur"a basarsanız üretilen kısım kaydedilir; yanıttaki kalın hisse sembollerine tıklayarak doğrudan hisse detayına gidebilirsiniz.',
      aEn: 'AI Copilot v2 streams live via server-managed Gemini 3.1/3.5 and reads your RLS-scoped account data: open holdings (live price, P&L, RSI, EMA200, score), closed trades, estimated cash ledger (transfers + filled orders), market regime, Screener fundamentals for mentioned tickers, and upcoming 60-day dividends. Threads sync to the cloud (use the "💬" switcher to switch, rename, or delete threads). Clicking Stop mid-reply saves the partial answer, Regenerate replaces the last reply in place, and bolded ticker pills open the Asset Detail view directly.',
      category: 'quant',
      tag: 'AI Copilot v2',
    },
  ];

  const filteredFaqs = useMemo(() => {
    return faqs.filter(faq => {
      const matchesCategory = selectedCategory === 'all' || faq.category === selectedCategory || (selectedCategory === 'faq');
      if (!matchesCategory) return false;

      if (!searchQuery.trim()) return true;

      const q = searchQuery.toLowerCase();
      const content = `${faq.qTr} ${faq.qEn} ${faq.aTr} ${faq.aEn} ${faq.tag}`.toLowerCase();
      return content.includes(q);
    });
  }, [faqs, selectedCategory, searchQuery]);

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      {/* Hero Knowledge Base Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-blue-600 via-indigo-700 to-slate-900 text-white p-6 sm:p-10 shadow-xl border border-blue-500/30">
        <div className="absolute -right-12 -top-12 w-64 h-64 bg-white/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -left-12 -bottom-12 w-64 h-64 bg-blue-400/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 max-w-3xl space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 backdrop-blur-md border border-white/20 text-xs font-bold text-blue-100">
            <span>💡</span>
            <span>{language === 'tr' ? 'VektorFin Akademi & Bilgi Merkezi' : 'VektorFin Academy & Documentation'}</span>
          </div>

          <h1 className="text-2xl sm:text-4xl font-black tracking-tight leading-tight">
            {language === 'tr'
              ? 'VektorFin\'ı Nasıl Kullanırsınız? Eksiksiz Rehber'
              : 'How to Use VektorFin: Complete User Guide'}
          </h1>

          <p className="text-sm sm:text-base text-blue-100/90 leading-relaxed">
            {language === 'tr'
              ? 'Borsa düşüşlerinde panik yapmadan sermayenizi nasıl büyüteceğinizi, kademeli alım (DCA) kurallarını, pozisyon hesaplayıcıyı, temettü arbitrajını ve birleşik YZ analiz planını öğrenin.'
              : 'Learn how to navigate corrections without panic, apply disciplined DCA accumulation, size positions mathematically, execute dividend tax arbitrage, and unlock unified AI trade blueprints.'}
          </p>

          {/* Search Box */}
          <div className="pt-2">
            <div className="relative max-w-xl">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-base">🔍</span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={language === 'tr' ? 'Örn: Kademeli Alım, Posizyon Hesapla, YZ Analiz, Temettü...' : 'Search: DCA, Position Calculator, AI Blueprint, Dividends...'}
                className="w-full pl-11 pr-10 py-3.5 rounded-2xl bg-white/95 dark:bg-[#0A0F1A]/95 text-slate-900 dark:text-white placeholder:text-slate-400 text-sm font-semibold shadow-lg focus:outline-none focus:ring-4 focus:ring-white/30 transition-all border border-white/20"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs font-bold p-1 rounded-full"
                >
                  ✕
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Category Navigation Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 no-scrollbar touch-pan-x -mx-3 px-3 sm:mx-0 sm:px-0">
        {categories.map((cat) => {
          const isSelected = selectedCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer shadow-xs active:scale-95 ${
                isSelected
                  ? 'bg-blue-600 text-white shadow-blue-500/30 ring-2 ring-blue-400/30'
                  : 'bg-white dark:bg-[#0A0F1A] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800'
              }`}
            >
              <span>{cat.icon}</span>
              <span>{language === 'tr' ? cat.labelTr : cat.labelEn}</span>
            </button>
          );
        })}
      </div>

      {/* 3-Step Quick Start Card */}
      <div className="bg-white dark:bg-[#090e1a] rounded-3xl p-5 sm:p-8 border border-slate-200/80 dark:border-slate-800/80 shadow-sm space-y-6">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-xl font-black">
              🚀
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                {language === 'tr' ? '3 Adımda Kolay Başlangıç Kılavuzu' : '3-Step Quick Start Guide'}
              </h2>
              <p className="text-xs text-slate-500">
                {language === 'tr' ? 'VektorFin ile ilk 5 dakikada kurumsal standartta yatırım yapın' : 'Get started like an institutional investor in 5 minutes'}
              </p>
            </div>
          </div>
          <span className="text-[10px] font-black px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
            {language === 'tr' ? 'HIZLI REHBER' : 'QUICK START'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0F1624]/50 border border-slate-200/70 dark:border-[#1E293B]/60 space-y-2">
            <div className="w-8 h-8 rounded-xl bg-blue-600 text-white font-black text-sm flex items-center justify-center shadow-md shadow-blue-500/30">
              1
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {language === 'tr' ? 'Sinyalleri & YZ Planını İnceleyin' : 'Scan Live Signals & AI Blueprint'}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {language === 'tr'
                ? 'Sinyaller sekmesine gidin. Yeşil "ALIM BÖLGESİ" etiketli kartlarda "💡 YZ Analiz & Planı" butonuna basarak tetiklenme şartlarını ve hedefleri inceleyin.'
                : 'Open the Signals tab. On setups marked "BUY ZONE", tap "💡 YZ Analiz & Planı" to inspect why it fired, invalidation conditions, and multi-tier targets.'}
            </p>
            <button
              onClick={() => onNavigateToTab('signals')}
              className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline pt-1 inline-flex items-center gap-1 cursor-pointer"
            >
              <span>{language === 'tr' ? 'Sinyallere Git' : 'Open Signals'}</span>
              <span>→</span>
            </button>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0F1624]/50 border border-slate-200/70 dark:border-[#1E293B]/60 space-y-2">
            <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white font-black text-sm flex items-center justify-center shadow-md shadow-emerald-500/30">
              2
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {language === 'tr' ? 'Posizyon Hesapla & Portföye Ekle' : 'Size Position & Add to Portfolio'}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {language === 'tr'
                ? '"Posizyon Hesapla" ile bütçenize göre risksiz lot miktarını öğrenin. Kâra geçtiğinizde "📋 Playbook" ile kademeli kâr alıp dipten geri toplama planını çalıştırın.'
                : 'Tap "Posizyon Hesapla" to size shares mathematically. When in profit, tap "📋 Playbook" to execute multi-tier scale-outs and buyback blueprints.'}
            </p>
            <button
              onClick={() => onNavigateToTab('portfolio')}
              className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline pt-1 inline-flex items-center gap-1 cursor-pointer"
            >
              <span>{language === 'tr' ? 'Portföye Git' : 'Open Portfolio'}</span>
              <span>→</span>
            </button>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0F1624]/50 border border-slate-200/70 dark:border-[#1E293B]/60 space-y-2">
            <div className="w-8 h-8 rounded-xl bg-purple-600 text-white font-black text-sm flex items-center justify-center shadow-md shadow-purple-500/30">
              3
            </div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {language === 'tr' ? 'Temettü Kartopu & Arbitraj ile Katlayın' : 'Compound via DRIP & Arbitrage'}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {language === 'tr'
                ? 'Nakit temettüleri DRIP kartopuyla yeniden hisseye dönüştürün ve Ex-date öncesi %10 stopaj kaybını önleyen arbitraj stratejisini uygulayın.'
                : 'Reinvest dividend payouts into additional shares and execute ex-date tax arbitrage to eliminate the 10% withholding tax leakage.'}
            </p>
            <button
              onClick={() => onNavigateToTab('dividend')}
              className="text-xs font-bold text-purple-600 dark:text-purple-400 hover:underline pt-1 inline-flex items-center gap-1 cursor-pointer"
            >
              <span>{language === 'tr' ? 'Temettü & Kartopu' : 'Open Dividends'}</span>
              <span>→</span>
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Core Concept Deep-Dives */}
      <div className="bg-white dark:bg-[#090e1a] rounded-3xl p-5 sm:p-8 border border-slate-200/80 dark:border-slate-800/80 shadow-sm space-y-6">
        <div>
          <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
            <span>🔬</span>
            <span>{language === 'tr' ? 'İnteraktif Strateji & Özellik Rehberi' : 'Interactive Feature & Strategy Walkthroughs'}</span>
          </h2>
          <p className="text-xs text-slate-500">
            {language === 'tr' ? 'Platformun tüm algoritmalarını, modüllerini ve matematiksel modellerini keşfedin' : 'Explore all platform algorithms, mathematical models, and modules'}
          </p>
        </div>

        {/* Tab Controls for Walkthrough */}
        <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2 overflow-x-auto no-scrollbar touch-pan-x">
          <button
            type="button"
            onClick={() => setActiveWalkthroughTab('signals')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeWalkthroughTab === 'signals'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            🎯 {language === 'tr' ? 'Sinyal & İşlem Planı' : 'Signals & Trade Plan'}
          </button>
          <button
            type="button"
            onClick={() => setActiveWalkthroughTab('screener')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeWalkthroughTab === 'screener'
                ? 'bg-cyan-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            🔍 {language === 'tr' ? 'Tarayıcı & Analiz Modalı' : 'Screener & Insights'}
          </button>
          <button
            type="button"
            onClick={() => setActiveWalkthroughTab('copilot')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeWalkthroughTab === 'copilot'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            💡 {language === 'tr' ? 'YZ Analiz & Planı Modalı' : 'AI Blueprint Modal'}
          </button>
          <button
            type="button"
            onClick={() => setActiveWalkthroughTab('playbook')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeWalkthroughTab === 'playbook'
                ? 'bg-indigo-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            📋 {language === 'tr' ? 'Kâr Al & Alttan Topla (Playbook)' : 'Scale-Out & Rebuy Playbook'}
          </button>
          <button
            type="button"
            onClick={() => setActiveWalkthroughTab('journal')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeWalkthroughTab === 'journal'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            📓 {language === 'tr' ? 'Günlük & Sepetler' : 'Journal & Buckets'}
          </button>
          <button
            type="button"
            onClick={() => setActiveWalkthroughTab('calculator')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeWalkthroughTab === 'calculator'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            🧮 {language === 'tr' ? 'Posizyon Hesaplama' : 'Position Calculator'}
          </button>
          <button
            type="button"
            onClick={() => setActiveWalkthroughTab('tax_arbitrage')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeWalkthroughTab === 'tax_arbitrage'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            🔄 {language === 'tr' ? 'Temettü Stopaj Arbitrajı' : 'Dividend Tax Arbitrage'}
          </button>
          <button
            type="button"
            onClick={() => setActiveWalkthroughTab('recovery')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeWalkthroughTab === 'recovery'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            🔁 {language === 'tr' ? 'Toparlanma Takibi' : 'Recovery Tracker'}
          </button>
          <button
            type="button"
            onClick={() => setActiveWalkthroughTab('orb')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeWalkthroughTab === 'orb'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            🔔 {language === 'tr' ? 'Açılış Seansı (ORB)' : 'Opening Range (ORB)'}
          </button>
          <button
            type="button"
            onClick={() => setActiveWalkthroughTab('catalysts')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeWalkthroughTab === 'catalysts'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            ⚡ {language === 'tr' ? 'KAP & Vektör Arama' : 'KAP & Vector Search'}
          </button>
          <button
            type="button"
            onClick={() => setActiveWalkthroughTab('dca')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeWalkthroughTab === 'dca'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            💧 {language === 'tr' ? 'Kademeli Alım (DCA)' : 'Staggered DCA'}
          </button>
          <button
            type="button"
            onClick={() => setActiveWalkthroughTab('stoploss')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeWalkthroughTab === 'stoploss'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            🛡️ {language === 'tr' ? 'Zarar Kes (Stop-Loss)' : 'Stop-Loss Discipline'}
          </button>
          <button
            type="button"
            onClick={() => setActiveWalkthroughTab('dividend')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeWalkthroughTab === 'dividend'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            💰 {language === 'tr' ? 'Temettü Kartopu (DRIP)' : 'Dividend DRIP'}
          </button>
          <button
            type="button"
            onClick={() => setActiveWalkthroughTab('gemini')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeWalkthroughTab === 'gemini'
                ? 'bg-purple-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            🤖 {language === 'tr' ? 'AI Copilot v2' : 'AI Copilot v2'}
          </button>
          <button
            type="button"
            onClick={() => setActiveWalkthroughTab('backtest')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              activeWalkthroughTab === 'backtest'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            🏆 {language === 'tr' ? '5Y Backtest & Karne' : '5Y Backtest & Scorecard'}
          </button>
        </div>

        {/* Walkthrough Content Panes */}
        {activeWalkthroughTab === 'signals' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-blue-500/10 via-indigo-500/5 to-slate-900/10 dark:from-blue-950/40 dark:via-indigo-950/20 dark:to-slate-900/40 border border-blue-500/30 space-y-3">
              <div className="flex items-center gap-2">
                <span className="text-base">🧠</span>
                <span className="text-xs font-black text-blue-700 dark:text-blue-300 uppercase tracking-wider">
                  {language === 'tr' ? 'Şeffaf Algoritma: Neden ve Nasıl Tetiklenir?' : 'Non-Black-Box Algorithmic Edge'}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? 'VektorFin asla "kara kutu" tahminler üretmez. Her sinyal kartında algoritmanın doğruladığı kesin nicel şartlar, strateji tezi ve matematiksel risk/ödül haritası listelenir. Böylece bir hisseyi neden aldığınızı ve hangi şartta çıkacağınızı her zaman tam olarak bilirsiniz.'
                  : 'VektorFin never relies on opaque black-box predictions. Every trade card explicitly enumerates the exact mathematical conditions satisfied, trade thesis rationale, and calculated risk-to-reward ratios so you always know why a setup triggered and where to exit.'}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#0F1624]/60 border border-slate-200 dark:border-[#1E293B] space-y-2">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-xs">✓</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {language === 'tr' ? '1. Neden Tetiklendi? (Tetikleyiciler)' : '1. Why It Fired (Triggers)'}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  {language === 'tr'
                    ? 'Fiyatın EMA20 üzerine geri çıkması, 20 günlük zirveden kontrollü düzeltme derinliği, 1.5x+ hacim patlaması ve mum gövdesinin üst %35 bantta kapanması gibi somut kurallar teyit edilir.'
                    : 'Confirms price reclaiming EMA20, controlled pullback depth off 20-day highs, 1.5x+ volume expansion, and bullish wick closure in the top 35% of the daily range.'}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#0F1624]/60 border border-slate-200 dark:border-[#1E293B] space-y-2">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold text-xs">🎯</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {language === 'tr' ? '2. Çok Kademeli Çıkış Planı' : '2. Multi-Tier Exit Blueprint'}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  {language === 'tr'
                    ? 'Hedef 1 (+1.25R) seviyesinde pozisyonun %50\'si satılır ve stop maliyete (breakeven) çekilerek sıfır riskli "Free Trade" moduna geçilir. Hedef 2 (+2.25R Koşucu) ile trend sürülür.'
                    : 'Target 1 (+1.25R) scales out 50% profit and shifts stop-loss to Breakeven for a risk-free ride. Target 2 (+2.25R Runner) lets remaining shares capture the extended macro trend.'}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#0F1624]/60 border border-slate-200 dark:border-[#1E293B] space-y-2">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center font-bold text-xs">🛡️</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {language === 'tr' ? '3. Geçersizlik Kuralı (Invalidation)' : '3. Thesis Invalidation Rule'}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                  {language === 'tr'
                    ? 'Fiyat stop seviyesine varmasa dahi teknik yapının çöktüğü anı (örneğin: "Kapanış EMA20 veya breakout barının altında gerçekleşirse") tespit ederek erken ve ucuz çıkış disiplini sağlar.'
                    : 'Specifies the precise technical event that dismantles the setup thesis (e.g., closing below EMA20), enabling disciplined capital defense before full stops are triggered.'}
                </p>
              </div>
            </div>

            {/* BIST vs US Market Dynamics Comparison Box */}
            <div className="p-4 rounded-2xl bg-slate-900 text-white border border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="text-base">⚖️</span>
                  <span className="text-xs font-black uppercase tracking-wider text-blue-400">
                    {language === 'tr' ? 'BIST vs. ABD (US) Piyasa Dinamikleri Farkı' : 'BIST vs. US Equities Market Dynamics'}
                  </span>
                </div>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-blue-900/60 text-blue-300 border border-blue-700/50">
                  Adaptive Regimes
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-800/70 border border-slate-700/70 space-y-1.5">
                  <div className="flex items-center gap-2 text-rose-400 font-bold">
                    <span>🇹🇷</span>
                    <span>{language === 'tr' ? 'BIST (Borsa İstanbul) Kuralları' : 'BIST Exchange Mechanics'}</span>
                  </div>
                  <ul className="space-y-1 text-slate-300 list-disc list-inside">
                    <li>{language === 'tr' ? 'Günlük +/- %10 taban/tavan marj sınırları ve devre kesici koruması' : '+/-10% daily circuit breaker bands and trading halt mechanisms'}</li>
                    <li>{language === 'tr' ? 'Taban kilidi riskini önleyen dinamik ATR stop tamponu (%4-%6)' : 'Dynamic ATR stop buffers (4%–6%) guarding against lock-limit traps'}</li>
                    <li>{language === 'tr' ? 'T0 (+%3) ve Hedef 1 tavan tavan senaryolarına göre optimize' : 'T0 (+3%) and Target 1 calibrated to respect daily price ceilings'}</li>
                  </ul>
                </div>

                <div className="p-3 rounded-xl bg-slate-800/70 border border-slate-700/70 space-y-1.5">
                  <div className="flex items-center gap-2 text-blue-400 font-bold">
                    <span>🇺🇸</span>
                    <span>{language === 'tr' ? 'ABD (Midas / US) Kuralları' : 'US Market Mechanics'}</span>
                  </div>
                  <ul className="space-y-1 text-slate-300 list-disc list-inside">
                    <li>{language === 'tr' ? 'Fiyat marj sınırı yok; devasa likidite ve küresel kurumsal hacim' : 'No price ceiling bands; massive global institutional liquidity'}</li>
                    <li>{language === 'tr' ? 'Bilanço (Earnings) öncesi gap riskini engelleyen filtreler' : 'Strict pre-earnings filters preventing overnight gap-down shocks'}</li>
                    <li>{language === 'tr' ? 'Genişletilmiş koşucu (+2.25R - +3.5R) ile mega trend sürüşü' : 'Extended runner targets (+2.25R to +3.5R) riding secular macro trends'}</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeWalkthroughTab === 'screener' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="p-4 sm:p-5 rounded-2xl bg-cyan-50 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800/70 space-y-2.5">
              <div className="flex items-center gap-2">
                <span className="text-base">🔍</span>
                <span className="text-xs font-black text-cyan-700 dark:text-cyan-300 uppercase tracking-wider">
                  {language === 'tr' ? 'Tarayıcı, Karşılaştırma & 2 Sütunlu Analiz Modalı' : 'Screener, Side-by-Side Compare & 2-Column Insights Modal'}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? '1.300+ ABD, BIST, ETF, REIT ve BDC varlığını 0–10 Bileşik Skor (Büyüme %40, Güç %35, Değerleme %25) ve hazır filtrelerle saniyeler içinde tarayın; 2–4 hisseyi yan yana karşılaştırın.'
                  : 'Screen 1,300+ US, BIST, ETF, REIT, and BDC assets using our 0–10 Composite Score (40% Growth, 35% Strength, 25% Value) and instant presets, or compare 2–4 tickers side by side.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-bold text-cyan-600 dark:text-cyan-400">
                  {language === 'tr' ? '1. 3 Bölgeli Değerleme' : '1. 3-Zone Valuation'}
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr'
                    ? 'İskontolu (≥7.0), Adil Değer (4.0–6.9) ve Pahalı (<4.0). Tablo ve grafik göstergesi aynı eşikleri kullanır.'
                    : 'Discounted (≥7.0), Fair Value (4.0–6.9), and Stretched (<4.0). Table badges and the visual gauge share exact thresholds.'}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-bold text-emerald-600 dark:text-emerald-400">
                  {language === 'tr' ? '2. 5Y Değerleme & Boğa/Ayı' : '2. 5Y Estimator & Debate'}
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr'
                    ? 'Hisseye tıklayın: sol tarafta 1A–YTD grafik + 200 EMA, sağda 5Y Adil Değer kaydırıcıları, Boğa/Ayı tartışması ve Risk Vetosu.'
                    : 'Click any row for a 1M–YTD chart + 200 EMA on the left, plus interactive 5Y Fair-Value sliders, Bull vs. Bear debate, and Risk Veto on the right.'}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-bold text-amber-600 dark:text-amber-400">
                  {language === 'tr' ? '3. Risk Bayrakları & Rakipler' : '3. Risk Flags & Peers'}
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr'
                    ? 'Negatif F/K, D/E > 1.5, 200 EMA altı ve yüksek volatilite otomatik işaretlenir; aynı sektördeki en iyi 6 rakiple tek tıkla kıyaslayın.'
                    : 'Flags negative P/E, D/E > 1.5, below 200 EMA, and high ATR (or "Insufficient data"), with 1-click Compare against top 6 sector peers.'}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-bold text-purple-600 dark:text-purple-400">
                  {language === 'tr' ? '4. Hacim Oranı & İzleme' : '4. Vol Ratio & Watchlist'}
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr'
                    ? 'Vol Ratio ≥ 1.3x kurumsal teyidi gösterir. ☆/★ ile izleme listesine ekleyin veya "+ Hisse Ekle" ile yeni sembol tanımlayın.'
                    : 'Vol Ratio ≥ 1.3x signals institutional confirmation. Star any row with ☆/★ for your Watchlist or use "+ Add Stock" to track new tickers.'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigateToTab('screener')}
              className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white font-bold text-xs inline-flex items-center gap-1.5 transition-all shadow-xs cursor-pointer active:scale-95"
            >
              <span>🔍</span>
              <span>{language === 'tr' ? 'Tarayıcı & Karşılaştır\'ı Aç' : 'Open Screener & Compare'}</span>
              <span>→</span>
            </button>
          </div>
        )}

        {activeWalkthroughTab === 'journal' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="p-4 sm:p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 space-y-2.5">
              <div className="flex items-center gap-2">
                <span className="text-base">📓</span>
                <span className="text-xs font-black text-emerald-700 dark:text-emerald-300 uppercase tracking-wider">
                  {language === 'tr' ? 'İşlem Günlüğü, Strateji Sepetleri & Sinyal Zamanlaması' : 'Trading Journal, Strategy Buckets & Signal Timing'}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? 'Disiplinli risk yönetimi için her pozisyonu girişte etiketleyin, kapalı işlemlerinizin performansını ölçün ve sinyal kartlarındaki oluşma/çıkış tarihlerini takip edin.'
                  : 'Tag every holding at entry so short-term trades never become accidental long-term bags, track realized win rate in your Trading Journal, and follow signal Placed / Max Exit dates.'}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-bold text-rose-600 dark:text-rose-400">
                  ⚡ {language === 'tr' ? 'Swing / Core / Dividend Sepetleri' : 'Swing / Core / Dividend Buckets'}
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr'
                    ? 'Swing: kesin stop-loss gerektirir (stopsızsa günlük uyarır). Core: uzun vadeli DCA büyüme. Dividend: temettü nakit akışı.'
                    : 'Swing: strict stop-loss required (Journal warns if unprotected). Core: long-term growth & planned DCA. Dividend: hold for income.'}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-bold text-blue-600 dark:text-blue-400">
                  📅 {language === 'tr' ? 'Oluşma & Maks. Çıkış Tarihi' : 'Placed & Max Exit Dates'}
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr'
                    ? 'Sinyal kartları tetiklenme tarihini (📅) ve stratejiye göre kalan maksimum işlem gününü (⏳ X gün kaldı) gösterir.'
                    : 'Signal cards display the trigger date (📅 Placed) and the planned holding time-stop (⏳ Max Exit, Xd left).'}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-bold text-amber-600 dark:text-amber-400">
                  🔁 {language === 'tr' ? 'Tekrarlayan Sinyal Kuralı' : 'Repeat Signal Rule'}
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr'
                    ? '2.–3. gün gelen aynı sinyal bir teyittir; tam pozisyonunuz varsa tekrar almayın. Sadece eksik lot veya destek geri çekilmesinde ekleyin.'
                    : 'A Day 2–3 repeat signal confirms validity — do not double-enter a full position. Only add if under-sized or on a clean pullback.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigateToTab('portfolio')}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs inline-flex items-center gap-1.5 transition-all shadow-xs cursor-pointer active:scale-95"
              >
                <span>💼</span>
                <span>{language === 'tr' ? 'Portföy & Günlüğü Aç' : 'Open Portfolio & Journal'}</span>
                <span>→</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateToTab('signals')}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs inline-flex items-center gap-1.5 transition-all shadow-xs cursor-pointer active:scale-95"
              >
                <span>🎯</span>
                <span>{language === 'tr' ? 'Sinyalleri Gör' : 'View Trade Signals'}</span>
                <span>→</span>
              </button>
            </div>
          </div>
        )}

        {activeWalkthroughTab === 'copilot' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="p-4 sm:p-5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 space-y-3">
              <div className="flex items-center gap-2">
                <span className="text-base">💡</span>
                <span className="text-xs font-black text-indigo-700 dark:text-indigo-300 uppercase tracking-wider">
                  {language === 'tr' ? 'Birleşik YZ Analiz & Planı Modalı' : 'Unified AI Co-Pilot & Trade Blueprint Modal'}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? 'Kartlarda önceden yer alan gereksiz uzunluktaki açılır akordeon kaldırılmış, tüm yapay zeka analizleri ve işlem planı tek bir butonda ("💡 YZ Analiz & Planı") toplanmıştır. Bu modal 4 ana sekmeden oluşur:'
                  : 'The redundant inline accordion has been removed from trade cards in favor of a unified modal ("💡 YZ Analiz & Planı"). This brings together 4 cohesive analytical views:'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-bold text-blue-600 dark:text-blue-400">1. Hızlı Bakış (Brief)</div>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr' ? 'Giriş, stop, hedefler, 10-yıldızlı güven skoru ve çok günlük kurumsal akümülasyon durumu.' : 'Entry, stop, targets, 10-star setup score, and multi-day accumulation badge.'}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-bold text-emerald-600 dark:text-emerald-400">2. YZ Kurulumu & Planı</div>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr' ? 'Onaylanan teknik tetikleyiciler listesi, tezi bozan geçersizlik kuralı ve kademeli kâr alma adımları.' : 'Itemized technical trigger checklist, invalidation rule, and multi-tier scale-out steps.'}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-bold text-purple-600 dark:text-purple-400">3. KAP & Piyasa Bağlamı</div>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr' ? 'Hisseyle ilgili son KAP bildirimleri, endeks trend rejimi (Bullish/Bearish) ve XU100/SPY göreceli gücü.' : 'Recent KAP company filings, index regime status (Bullish/Bearish), and relative strength.'}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-bold text-amber-600 dark:text-amber-400">4. AI Asistanı (Gemini)</div>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr' ? 'Hisseye özel doğal dilde senaryo soruları sorabileceğiniz interaktif yapay zeka danışmanı.' : 'Conversational agent powered by Gemini for scenario analysis and custom risk queries.'}
                </p>
              </div>
            </div>
          </div>
        )}

        {activeWalkthroughTab === 'playbook' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-indigo-500/10 via-purple-500/5 to-slate-900/10 dark:from-indigo-950/40 dark:via-purple-950/20 dark:to-slate-900/40 border border-indigo-500/30 space-y-3">
              <div className="flex items-center gap-2">
                <span className="text-base">📋</span>
                <span className="text-xs font-black text-indigo-700 dark:text-indigo-300 uppercase tracking-wider">
                  {language === 'tr' ? 'Otonom Kâr Al & Geri Toplama Planı (AI Trade Playbook)' : 'Autonomous Scale-Out & Pullback Rebuy Playbook'}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? 'Portföyünüzde kâra geçmiş bir hissede en zor psikolojik karar: "Ne zaman satmalıyım?" ve "Düzeltme yaparsa nereden daha ucuza geri alabilirim?" sorularıdır. VektorFin, her portföy varlığı için canlı teknik göstergeleri (RSI, SMA50, SMA200), maliyetinizi ve KAP bildirimlerini analiz ederek matematiksel 3 kademeli uygulama planı üretir:'
                  : 'For profitable holdings, the most challenging trading dilemmas are: "When should I bank profits?" and "Where can I rebuy cheaper during a correction without FOMO?" VektorFin analyzes real-time indicators (RSI, 50/200 SMAs), your entry cost, and KAP disclosures to generate an itemized 3-tier execution blueprint:'}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">1. Kademe: %50 Kâr Al (Hedef 1)</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold">+6% – +12%</span>
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr'
                    ? 'Yapısal teknik direnç seviyesinde elinizdeki lotların yarısı satılır. İlk kâr kasaya kilitlenir ve sermaye serbest bırakılır.'
                    : 'Half of your position is scaled out into structural resistance, banking realized gains and freeing up liquidity.'}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-blue-600 dark:text-blue-400">2. Başabaş Kalkanı (Breakeven Shield)</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-bold">Free Trade</span>
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr'
                    ? '1. Kademe kâr alındığı an, kalan %50 lotun stop-loss seviyesi doğrudan alış maliyetinize yükseltilir. Piyasa çökse bile zarar etmeniz imkansız hale gelir.'
                    : 'The moment Tranche 1 is banked, the stop loss on remaining runner shares moves to your entry cost. The trade becomes strictly risk-free.'}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-purple-600 dark:text-purple-400">3. Kademe: Trend Koşucusu (Hedef 2)</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 font-bold">+18% – +30%</span>
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr'
                    ? 'Kalan %50 lot ile büyük makro trend genişlemesi sürülür. Tepeyi erken tahmin etmek yerine trend bozulana kadar pozisyonda kalınır.'
                    : 'The remaining 50% rides macro trend expansion with a trailing stop rather than prematurely exiting a runaway winner.'}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 space-y-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-sm">🔄</span>
                <span className="font-bold text-indigo-900 dark:text-indigo-200">
                  {language === 'tr' ? 'Alttan Geri Toplama Planı (Pullback Rebuy Zone): Lot Artırma Sihri' : 'The Pullback Re-Accumulation Blueprint: Compounding Shares'}
                </span>
              </div>
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? 'Kâr satışından elde ettiğiniz nakit kenarda bekletilir. Hisse beklenen kâr realizasyonu düzeltmesini yapıp Fibonacci 0.382 – 0.50 destek bölgesine gerilediğinde, sistem alım kademelerini gösterir. Böylece tepe fiyattan kovalamak yerine düzeltmede risksiz biçimde önceki sattığınızdan daha çok lot geri toplayarak bileşik getiri sağlarsınız.'
                  : 'Banked cash from your scale-out is kept ready. When the stock initiates a healthy retracement into its mathematical Fibonacci 0.382–0.50 support pocket, the playbook highlights exact re-accumulation levels. You compound shares at lower prices without top-tick FOMO.'}
              </p>
              <div className="pt-1 flex items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-white dark:bg-indigo-900/60 font-mono font-bold text-indigo-700 dark:text-indigo-300">
                  {language === 'tr' ? '🛡️ 1-Tıkla Portföy Stopunu Güncelle' : '🛡️ 1-Click Sync Stop to Portfolio'}
                </span>
                <span className="text-[11px] text-slate-500">
                  {language === 'tr' ? 'Modal içindeki butonla hesaplanan geçersizlik seviyesini anında canlı portföyünüze kaydedin.' : 'Instantly commit the calculated invalidation stop to your active portfolio ledger.'}
                </span>
              </div>
            </div>
          </div>
        )}

        {activeWalkthroughTab === 'calculator' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="p-4 sm:p-5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-2">
              <span className="text-xs font-black text-emerald-700 dark:text-emerald-300 uppercase tracking-wider block">
                {language === 'tr' ? 'Matematiksel Posizyon Büyüklüğü Hesaplama (Position Sizing)' : 'Mathematical Capital Risk Budgeting'}
              </span>
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? 'Başarılı yatırımcılar ne kadar kazanacaklarına değil, tek bir işlemde ne kadar kaybedebileceklerine odaklanır. Sinyal kartındaki "Posizyon Hesapla" butonu, portföyünüzün %1 veya %2\'sinden fazlasını asla riske atmayacak şekilde lot miktarını otomatik belirler.'
                  : 'Professional traders control risk first. The "Posizyon Hesapla" modal automatically solves for optimal lot sizing so that no single setup risks more than 1% or 2% of your total liquid account equity.'}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-slate-900 text-white border border-slate-800 space-y-3 font-mono text-xs">
              <div className="text-amber-400 font-bold"># Posizyon Boyutlandırma Formülü:</div>
              <div className="space-y-1 text-slate-300">
                <p>1. Sermaye Riski = Toplam Portföy × Risk Toleransı (%) [Örn: ₺100,000 × %1 = ₺1,000]</p>
                <p>2. Hisse Başına Risk = Giriş Fiyatı - Stop-Loss [Örn: ₺350 - ₺332.50 = ₺17.50]</p>
                <p>3. Alınacak Lot Sayısı = Sermaye Riski / Hisse Başına Risk [₺1,000 / ₺17.50 = 57 Lot]</p>
                <p>4. Toplam Pozisyon Tutarı = 57 Lot × ₺350 = ₺19,950 (%19.9 Portföy Ağırlığı)</p>
              </div>
            </div>
          </div>
        )}

        {activeWalkthroughTab === 'tax_arbitrage' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="p-4 sm:p-5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-2">
              <span className="text-xs font-black text-amber-700 dark:text-amber-300 uppercase tracking-wider block">
                {language === 'tr' ? 'BIST Temettü Dağıtımında Stopaj Arbitrajı Mantığı' : 'BIST Ex-Dividend Tax Arbitrage Mechanics'}
              </span>
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? 'Borsa İstanbul\'da temettü dağıtım günü (Ex-Date) hisse senedinin açılış fiyatı dağıtılan BRÜT temettü kadar doğrudan düşer. Ancak bireysel yatırımcı %10 STOPAJ (vergi) kesintisi sonrası NET temettü alır. Öte yandan BIST hisse alım-satımında sermaye kazancı vergisi %0\'dır.'
                  : 'On Borsa Istanbul, the stock\'s opening price drops by the exact GROSS dividend on ex-date. Yet domestic individual investors only receive the NET dividend after a 10% withholding tax. Conversely, capital gains on BIST equities are taxed at 0%.'}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#0F1624]/60 border border-slate-200 dark:border-[#1E293B] space-y-2">
                <span className="font-bold text-rose-600 dark:text-rose-400 block">Senaryo A: Hisseyi Temettüye Taşımak</span>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr'
                    ? 'Hisse ₺10 brüt temettü dağıttığında fiyatı ₺10 düşer. Fakat hesabınıza ₺9 net temettü geçer. Hisse başı ₺1.00 (%10) doğrudan vergi sızıntısı yaşanır.'
                    : 'A ₺10 gross dividend drops price by ₺10. But you receive only ₺9 net cash. You instantly incur a ₺1.00 (10%) tax leakage to withholding tax.'}
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#0F1624]/60 border border-slate-200 dark:border-[#1E293B] space-y-2">
                <span className="font-bold text-emerald-600 dark:text-emerald-400 block">Senaryo B: Dağıtım Öncesi Satıp Sonrası Geri Almak</span>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr'
                    ? 'Ex-date öncesi seans kapanışında hisseyi satıp, ex-date sabahı ₺10 iskontolu fiyattan geri alırsanız, sıfır komisyon ile %10 stopaj kesintisi tamamen cebinizde kalır!'
                    : 'Selling right before the ex-date and repurchasing at the ex-date opening discounted price legally captures the 10% withholding tax spread without paying dividend tax.'}
                </p>
              </div>
            </div>
          </div>
        )}

        {activeWalkthroughTab === 'recovery' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="p-4 sm:p-5 rounded-2xl bg-cyan-50 dark:bg-cyan-950/40 border border-cyan-200 dark:border-cyan-800 space-y-2">
              <span className="text-xs font-black text-cyan-700 dark:text-cyan-300 uppercase tracking-wider block">
                {language === 'tr' ? 'İşlem Sonrası Toparlanma Takibi (Post-Exit Recovery Tracking)' : 'Post-Exit Recovery Tracking Architecture'}
              </span>
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? 'Günlük pipeline\'ın 10. adımında çalışan bu modül; stop seviyesine değerek kapanan veya vadesi dolan sinyallerin sonraki 5, 10 ve 20 seanslık fiyat hareketini izler. Hissenin sonradan Hedef 1\'e veya yeni 20 günlük zirveye ulaşıp ulaşmadığını kayıt altına alır.'
                  : 'Operating in Step 10 of the daily pipeline, this system tracks closed/stopped setups for 5, 10, and 20 sessions post-exit. It records whether the asset subsequently rebounded to Target 1, Target 2, or set new 20-day highs.'}
              </p>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-900 text-white border border-slate-800 text-xs space-y-2">
              <span className="font-bold text-amber-400 block">🛡️ Geçmiş Backtest Defteri Asla Bozulmaz</span>
              <p className="text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? 'Toparlanma takibi bağımsız bir gözlem katmanıdır. Tarihsel geriye dönük testlerde (backtest) bir işlem stop olduysa stop olarak kalır. Bu sayede hem katı sermaye koruma disiplini korunur hem de algoritmalarımızın stop mesafelerinin "likidite avlarına" karşı çok sıkı olup olmadığı bilimsel olarak ölçülür.'
                  : 'Recovery tracking operates as a read-only empirical observation layer. It NEVER alters historical backtest trades or converts losses into wins. This safeguards execution discipline while providing quant data on whether stops were set too tightly.'}
              </p>
            </div>
          </div>
        )}

        {activeWalkthroughTab === 'orb' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="p-4 sm:p-5 rounded-2xl bg-orange-50 dark:bg-orange-950/40 border border-orange-200 dark:border-orange-800 space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-base">🔔</span>
                <span className="text-xs font-black text-orange-700 dark:text-orange-300 uppercase tracking-wider block">
                  {language === 'tr' ? 'Canlı 10:00 BIST Seansı & 15-Dakikalık ORB Kırılım Radarı' : 'Live 10:00 AM BIST Session & 15-Minute ORB Breakout Radar'}
                </span>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? 'Borsa İstanbul saat 10:00\'da açıldığında, günün ilk 15 dakikasında (10:00–10:15) oluşan fiyat aralığı (ORB koridoru) kurumsal fonların yönünü belirler. Fiyat bu tavanı 20 günlük açılış ortalamasının en az 1.5 katı hacimle yukarı kırdığında ve pozitif gap ile desteklendiğinde gün boyu sürecek güçlü bir momentum avantajı yakalanır.'
                  : 'When Borsa Istanbul opens at 10:00 AM TRT, the price corridor established in the opening 15 minutes (10:00–10:15) reveals institutional intent. Assets breaking above this ceiling on >= 1.5x volume expansion with positive gaps generate powerful intraday continuation.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1">
                <span className="font-bold text-emerald-600 dark:text-emerald-400 block">🟢 Açılış Gap Oranı</span>
                <span className="text-slate-500">Pozitif açılış boşluğu (%0.5 – %2.5) kurumsal alıcı iştahını doğrular.</span>
              </div>
              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1">
                <span className="font-bold text-amber-600 dark:text-amber-400 block">🔥 Hacim Çarpanı &ge; 1.5x</span>
                <span className="text-slate-500">İlk 15 dakikalık hacmin 20 günlük seans açılış ortalamasını katlaması.</span>
              </div>
              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1">
                <span className="font-bold text-blue-600 dark:text-blue-400 block">⚡ 15D Zirve Kırılımı</span>
                <span className="text-slate-500">10:15 tavanının üzerinde kalıcı mum kapanışı yukarı yönü garantiler.</span>
              </div>
              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1">
                <span className="font-bold text-indigo-600 dark:text-indigo-400 block">💼 Portföyüm Filtresi</span>
                <span className="text-slate-500">Kendi elinizdeki hisselerden kaçının seans açılışında kırdığını tek tıkla süzün.</span>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0F1624]/60 border border-slate-200 dark:border-[#1E293B] text-xs space-y-2">
              <span className="font-bold text-slate-900 dark:text-white block">
                {language === 'tr' ? 'Portföy Kartlarında Anlık 10:00 Açılış Rozetleri:' : 'Real-Time 10:00 AM Opening Badges on Portfolio Cards:'}
              </span>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                {language === 'tr'
                  ? 'Portföyüm sayfasına girdiğinizde her hissenin yanında canlı açılış durumu görünür: "⚡ 15m Zirve" (15 dakikalık tavanı kıranlar), "🟢 10:00: +%1.4" (pozitif açanlar) veya "🔴 10:00: -%0.8" (satış baskılı açanlar). Üst banttaki "Seansı Yenile" butonuyla TradingView verilerini istediğiniz an tazeleyebilirsiniz.'
                  : 'Inside My Portfolio, each holding row displays a live morning status badge: "⚡ 15m Zirve" (15m high breakout), "🟢 10:00: +1.4%" (bullish drift), or "🔴 10:00: -0.8%" (downward gap). Tap "Seansı Yenile" to trigger on-demand TradingView session sync.'}
              </p>
            </div>
          </div>
        )}

        {activeWalkthroughTab === 'catalysts' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="p-4 sm:p-5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-base">⚡</span>
                <span className="text-xs font-black text-rose-700 dark:text-rose-300 uppercase tracking-wider block">
                  {language === 'tr' ? 'KAP Bildirimleri & Vektör Semantik Arama (pgvector)' : 'KAP Catalysts & Vector Semantic Search (pgvector)'}
                </span>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? 'Kamuyu Aydınlatma Platformu\'nda günde yüzlerce bildirim yayımlanır. VektorFin, yapay zeka vektör gömmeleri (Gemini embeddings) ve Supabase pgvector motoru kullanarak şirket açıklamalarını anlamsal olarak analiz eder ve hisse fiyatına doğrudan etki eden kurumsal katalizörleri ayıklar.'
                  : 'Hundreds of disclosures are published daily on KAP. VektorFin uses Gemini embeddings and Supabase pgvector to analyze corporate filings semantically, extracting high-impact institutional catalysts.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <span className="font-bold text-emerald-600 dark:text-emerald-400 block">💎 Pay Geri Alımları (Buybacks)</span>
                <p className="text-slate-500">Şirket yönetiminin hisseyi ucuz bulup kendi hisselerini piyasadan toplaması en güçlü pozitif taban desteğidir.</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <span className="font-bold text-blue-600 dark:text-blue-400 block">🏗️ Yeni İş İlişkileri & İhaleler</span>
                <p className="text-slate-500">Ciroya ve net kâra doğrudan katkı sağlayan yüksek tutarlı yurt içi ve yurt dışı sözleşme onayları.</p>
              </div>
              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <span className="font-bold text-purple-600 dark:text-purple-400 block">🧠 pgvector Semantik Tarama</span>
                <p className="text-slate-500">Tam kelime eşleşmesi aramadan "fabrika kapasite artışı" veya "ihale" yazdığınızda anlamsal olarak ilgili tüm bildirimleri getirir.</p>
              </div>
            </div>
          </div>
        )}

        {activeWalkthroughTab === 'dca' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="p-4 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 space-y-2">
              <span className="text-xs font-black text-blue-700 dark:text-blue-300 uppercase tracking-wider block">
                {language === 'tr' ? 'Kademeli Alım (DCA) Örnek Senaryosu:' : 'Real-World DCA Accumulation Scenario:'}
              </span>
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? 'Diyelim ki ISMEN hissesini ₺32.60\'tan 76 adet aldınız (Maliyet: ₺2,477). BIST düzeltmeye girdi ve hisse ₺31.08\'e geriledi. Eğer panik yapıp satarsanız ₺115 zarar edersiniz. Ancak sistemin tavsiye ettiği gibi 2. Kademede 66 adet daha eklerseniz ortalama maliyetiniz ₺31.89\'a düşer! Hisse ₺28.78\'e indiğinde 3. Kademeyi eklerseniz maliyet ₺30.15\'e iner ve hisse en ufak bir tepki verdiğinde doğrudan kâra geçersiniz.'
                  : 'Suppose you buy 76 shares of ISMEN at ₺32.60 (Cost: ₺2,477). If BIST pulls back and price falls to ₺31.08, panic selling locks in a loss. But deploying Tranche 2 (66 shares) immediately drops your cost basis to ₺31.89! Adding Tranche 3 near ₺28.78 drops your average to ₺30.15, meaning any market rebound immediately turns the entire position into net profit.'}
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0F1624]/60 border border-slate-200 dark:border-[#1E293B]">
                <span className="font-bold text-slate-900 dark:text-white block mb-1">Tranche 1: %33</span>
                <span className="text-slate-500">İlk sinyal teyidinde pozisyon açma</span>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0F1624]/60 border border-slate-200 dark:border-[#1E293B]">
                <span className="font-bold text-slate-900 dark:text-white block mb-1">Tranche 2: %33</span>
                <span className="text-slate-500">Destek testinde maliyet düşürme</span>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0F1624]/60 border border-slate-200 dark:border-[#1E293B]">
                <span className="font-bold text-slate-900 dark:text-white block mb-1">Tranche 3: %34</span>
                <span className="text-slate-500">Aşırı iskontolu dip dönüşünde alım</span>
              </div>
            </div>
          </div>
        )}

        {activeWalkthroughTab === 'stoploss' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 space-y-2">
              <span className="text-xs font-black text-rose-700 dark:text-rose-300 uppercase tracking-wider block">
                {language === 'tr' ? 'Stop-Loss Ne Zaman Çalıştırılmalı?' : 'When to Honor Stop-Losses:'}
              </span>
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? 'Kısa vadeli momentum ve swing hisselerinde (örneğin AKBNK stop seviyesi ₺67.50 kırıldığında) piyasa yapısı bozulmuştur. Burada inatlaşıp beklemek sermayenizi kilitleyebilir. Sistem pozisyonunuz stop-loss seviyesini aştığında "PAUSE" uyarısı verir. Bu hisselerde toparlanma tepkisinde nakite geçip, sermayenizi TURSG ve ISMEN gibi yüksek temettülü sağlam şirketlere kaydırmalısınız.'
                  : 'For short-term swing setups (such as AKBNK breaching its ₺67.50 stop level), technical structure is invalidated. Bagholding ties up valuable capital. The engine marks this as PAUSE. Capital should be disciplined, cutting risk on bounces and rotating into dependable dividend compounders like TURSG and ISMEN.'}
              </p>
            </div>
          </div>
        )}

        {activeWalkthroughTab === 'dividend' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 space-y-2">
              <span className="text-xs font-black text-emerald-700 dark:text-emerald-300 uppercase tracking-wider block">
                {language === 'tr' ? 'Bileşik Getiri Kartopu (DRIP):' : 'The Compounding DRIP Snowball:'}
              </span>
              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? 'ISMEN %8.55, TURSG %7.09, TRGYO %5.20 ve SCHD %3.80 gibi hisseler piyasa düşse dahi nakit üretir. "Kartopu & Projeksiyon" sekmesinde bu nakit akışını simüle edebilirsiniz. Her yıl temettünüzle yeni hisse aldığınızda, sonraki yıl hem eski hisseleriniz hem de bedava aldığınız yeni hisseler temettü öder. Bu geometrik büyüme 10 yıl içinde finansal özgürlük sağlar.'
                  : 'Quality assets like ISMEN (8.55%), TURSG (7.09%), and SCHD (3.80%) generate hard cashflow regardless of short-term market noise. Reinvesting this cashflow generates an exponential compounding curve where free shares produce additional dividends every subsequent year.'}
              </p>
            </div>
          </div>
        )}

        {activeWalkthroughTab === 'gemini' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="p-4 sm:p-5 rounded-2xl bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 space-y-2.5">
              <div className="flex items-center gap-2">
                <span className="text-base">🤖</span>
                <span className="text-xs font-black text-purple-700 dark:text-purple-300 uppercase tracking-wider block">
                  {language === 'tr' ? 'AI Piyasa & Portföy Copilot v2 (Canlı Veri + Bulut Sohbet)' : 'AI Market & Portfolio Copilot v2 (Live Data + Cloud Threads)'}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? 'AI Copilot v2 herhangi bir harici anahtar kurulumu gerektirmeden sunucu tarafındaki Gemini 3.1/3.5 motoruyla gerçek zamanlı akış (streaming) sunar. Sadece sizin hesabınıza özel RLS korumalı portföy, nakit defteri ve 60 günlük temettü takvimiyle çalışır.'
                  : 'AI Copilot v2 streams responses in real time using our server-managed Gemini 3.1/3.5 backend — no personal API key setup required. It automatically reads your RLS-scoped live portfolio, estimated cash ledger, and 60-day upcoming dividend calendar.'}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-bold text-purple-600 dark:text-purple-400">
                  {language === 'tr' ? 'Canlı Portföy & Nakit' : 'Live Portfolio & Cash'}
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr'
                    ? 'Açık pozisyonlarınızı (fiyat, K/Z, RSI, EMA200, skor), kapalı satışlarınızı ve tahmini nakit bakiyenizi görerek kademeli DCA planı çıkarır.'
                    : 'Reads open holdings (live price, P&L, RSI, EMA200, score), closed sells, and estimated cash for concrete DCA & sizing plans.'}
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-bold text-indigo-600 dark:text-indigo-400">
                  {language === 'tr' ? 'Bulut Sohbet & Durdur' : 'Cloud Threads & Stop'}
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr'
                    ? 'Her açılışta temiz sohbet başlar; "💬" menüsünden eski sohbetlere geçin, adlandırın (✎) veya silin. Durdur ve Yenile (↻) desteklidir.'
                    : 'Opens to a clean chat; use the "💬" switcher to browse, rename (✎), or delete cloud threads. Supports Stop (saves partial) & Regenerate.'}
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0A0F1A] border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="font-bold text-cyan-600 dark:text-cyan-400">
                  {language === 'tr' ? 'Tıklanabilir Hisse Çipleri' : 'Clickable Ticker Chips'}
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  {language === 'tr'
                    ? 'Yanıtlarda geçen kalın hisse kodlarına (örn. THYAO.IS, NVDA, TRIN) tıklayarak doğrudan grafik ve temel analiz sayfasını açın.'
                    : 'Click any bolded stock ticker (e.g. THYAO.IS, NVDA, TRIN) inside Copilot replies to jump straight to its Asset Detail view.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigateToTab('assistant')}
                className="px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs inline-flex items-center gap-1.5 transition-all shadow-xs cursor-pointer active:scale-95"
              >
                <span>🤖</span>
                <span>{language === 'tr' ? 'AI Copilot\'u Aç' : 'Open AI Copilot'}</span>
                <span>→</span>
              </button>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 font-bold text-xs inline-flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
                >
                  <span>⚙️</span>
                  <span>{language === 'tr' ? 'Ayarlar' : 'Settings'}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {activeWalkthroughTab === 'backtest' && (
          <div className="space-y-4 animate-in fade-in duration-200">
            <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-amber-500/10 via-orange-500/5 to-slate-900/10 dark:from-amber-950/40 dark:via-orange-950/20 dark:to-slate-900/40 border border-amber-500/30 space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-base">🏆</span>
                <span className="text-xs font-black text-amber-700 dark:text-amber-300 uppercase tracking-wider">
                  {language === 'tr' ? '5 Yıllık Gerçekleşen İstatistiksel Backtest Raporu (2021–2026)' : '5-Year Empirical Institutional Backtest Report (2021–2026)'}
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? 'BIST 100 (101 hisse) ve ABD (32 mega-cap hisse ve ETF) üzerinde 5 yıllık geçmiş veride tüm stratejiler komisyon ve kayma (slippage) dahil edilerek test edilmiştir. Tek tip kurallar yerine piyasa mikro-yapılarına göre ayrıştırılmış strateji filtreleri uygulanmaktadır.'
                  : 'All quantitative strategies were tested across 5 years of historical data on 101 BIST stocks and 32 US tickers with realistic commissions and slippage. Market-differentiated rules outperform universal static models by aligning with each exchange\'s microstructure.'}
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0F1624]/60 border border-slate-200 dark:border-[#1E293B] space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#1E293B] pb-2">
                  <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                    <span>🇹🇷</span>
                    <span>Borsa İstanbul (BIST 100) — En İyi Stratejiler</span>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold">
                    Kombine: +%749.9 (1.55 Sharpe)
                  </span>
                </div>
                <div className="space-y-2">
                  <div className="flex justify-between items-center p-2 rounded-xl bg-white dark:bg-[#0A0F1A] border border-slate-100 dark:border-slate-800">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white block">🚀 Momentum Breakout</span>
                      <span className="text-[11px] text-slate-500">20 Günlük Zirve Kırılımı + Hacim</span>
                    </div>
                    <div className="text-right">
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 block">+%797.1</span>
                      <span className="text-[10px] text-slate-400">Sharpe: 1.69 | %56.7 WR</span>
                    </div>
                  </div>

                  <div className="flex justify-between items-center p-2 rounded-xl bg-white dark:bg-[#0A0F1A] border border-slate-100 dark:border-slate-800">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white block">🛡️ Trend Pullback Reclaim</span>
                      <span className="text-[11px] text-slate-500">Düzeltme & EMA20 Geri Kazanımı</span>
                    </div>
                    <div className="text-right">
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 block">+%579.7</span>
                      <span className="text-[10px] text-slate-400">Sharpe: 1.70 | MaxDD: -%23.6</span>
                    </div>
                  </div>

                  <div className="flex justify-between items-center p-2 rounded-xl bg-white dark:bg-[#0A0F1A] border border-slate-100 dark:border-slate-800">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white block">⚓ Anchored VWAP Bounce</span>
                      <span className="text-[11px] text-slate-500">60G Kurumsal Dip Testi</span>
                    </div>
                    <div className="text-right">
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 block">+%210.2</span>
                      <span className="text-[10px] text-slate-400">Sharpe: 0.86 | PF: 1.22</span>
                    </div>
                  </div>

                  <div className="flex justify-between items-center p-2 rounded-xl bg-white dark:bg-[#0A0F1A] border border-slate-100 dark:border-slate-800">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white block">⚡ High Tight Flag (HTF)</span>
                      <span className="text-[11px] text-slate-500">+%60+ Yükseliş Sonrası Dar Bayrak</span>
                    </div>
                    <div className="text-right">
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 block">+%32.4</span>
                      <span className="text-[10px] text-slate-400">%66.7 WR | PF: 2.89 | MaxDD: -%5.1</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#0F1624]/60 border border-slate-200 dark:border-[#1E293B] space-y-3">
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#1E293B] pb-2">
                  <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white">
                    <span>🇺🇸</span>
                    <span>ABD Borsaları (Midas / US) — En İyi Stratejiler</span>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400 font-bold">
                    Düşük Risk / Drawdown Odaklı
                  </span>
                </div>
                <div className="space-y-2">
                  <div className="flex justify-between items-center p-2 rounded-xl bg-white dark:bg-[#0A0F1A] border border-slate-100 dark:border-slate-800">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white block">🛡️ Trend Pullback Reclaim</span>
                      <span className="text-[11px] text-slate-500">ABD'nin #1 Numaralı Trend Motoru</span>
                    </div>
                    <div className="text-right">
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 block">+%36.2</span>
                      <span className="text-[10px] text-slate-400">PF: 1.33 | MaxDD: Sadece -%14.2</span>
                    </div>
                  </div>

                  <div className="flex justify-between items-center p-2 rounded-xl bg-white dark:bg-[#0A0F1A] border border-slate-100 dark:border-slate-800">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white block">🪤 Liquidity Sweep Reclaim</span>
                      <span className="text-[11px] text-slate-500">20G Stop Avı & Kurumsal Emilim</span>
                    </div>
                    <div className="text-right">
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 block">+%21.7</span>
                      <span className="text-[10px] text-slate-400">PF: 1.17 | Kurumsal Dark-Pool</span>
                    </div>
                  </div>

                  <div className="flex justify-between items-center p-2 rounded-xl bg-white dark:bg-[#0A0F1A] border border-slate-100 dark:border-slate-800">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white block">🎯 Connors RSI-2 Rebound</span>
                      <span className="text-[11px] text-slate-500">Stage-2'de Panik Dip Dönüşü (RSI2 &le; 10)</span>
                    </div>
                    <div className="text-right">
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 block">+%19.6</span>
                      <span className="text-[10px] text-slate-400">%53.4 WR | MaxDD: -%15.8</span>
                    </div>
                  </div>

                  <div className="flex justify-between items-center p-2 rounded-xl bg-white dark:bg-[#0A0F1A] border border-slate-100 dark:border-slate-800">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white block">📐 Minervini VCP Pattern</span>
                      <span className="text-[11px] text-slate-500">Oynaklık Daralması & Dar Pivot Kırılımı</span>
                    </div>
                    <div className="text-right">
                      <span className="font-mono font-bold text-blue-600 dark:text-blue-400 block">Sıfır Risk Savunması</span>
                      <span className="text-[10px] text-slate-400">MaxDD: -%4.7 | 1:3+ Asimetrik</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-900 text-white border border-slate-800 text-xs space-y-1.5">
              <span className="font-bold text-amber-400 block">⚠️ ABD'de Ham Breakout Neden Kaldırıldı?</span>
              <p className="text-slate-300 leading-relaxed">
                {language === 'tr'
                  ? 'ABD mega-cap hisselerinde (AAPL, NVDA, MSFT vb.) basit 20 günlük tepe kırılımları (-%5.2) kurumsal algoritmaların likidite avı nedeniyle sıkça sahte kırılıma (whipsaw) yol açar. Bu nedenle ABD pazarında kırılımlar yerine Minervini VCP (dar pivot), Pullback Reclaim (+%36.2) ve Likidite Avı (+%21.7) kullanılmaktadır. BIST\'te ise taban kuralı korumasıyla ham kırılımlar (+%797.1) lider durumdadır.'
                  : 'In US large caps, naive 20-day breakouts (-5.2%) are frequently exploited by institutional algorithms as liquidity traps. Thus, US screening focuses on Volatility Contractions (VCP), Pullback Reclaims (+36.2%), and Liquidity Sweeps (+21.7%). Conversely, on BIST, cluster momentum and circuit breaker guards make raw breakouts (+797.1%) the highest alpha generator.'}
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Every Page in the App Explained (All 9 Modules) */}
      <div className="space-y-4">
        <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
          <span>📱</span>
          <span>{language === 'tr' ? '9 Temel Modül ve Sayfa Rehberi' : 'All 9 Platform Modules & Views Explained'}</span>
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Card 1: Sinyaller */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#090e1a] border border-slate-200/80 dark:border-slate-800/80 shadow-xs space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="text-2xl p-2 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600">🎯</span>
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  {language === 'tr' ? 'Sinyaller & Fırsatlar' : 'Signals & Alpha Picks'}
                </h3>
                <span className="text-[10px] text-slate-400">
                  {language === 'tr' ? 'Algoritmik Sinyaller & YZ Planı' : 'Algorithmic Setups & AI Blueprint'}
                </span>
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {language === 'tr'
                ? 'Pullback Reclaim, Minervini VCP ve Kurumsal Likidite taramaları. Her kartta "Posizyon Hesapla" ve "💡 YZ Analiz & Planı" butonları yer alır.'
                : 'Pullback Reclaims, Minervini VCP, and Institutional Sweeps. Each card provides instant access to the Position Calculator and unified AI Blueprint.'}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => onNavigateToTab('signals')}
                className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                {language === 'tr' ? 'Sayfayı Aç →' : 'Open View →'}
              </button>
            </div>
          </div>

          {/* Card 2: Portföy */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#090e1a] border border-slate-200/80 dark:border-slate-800/80 shadow-xs space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="text-2xl p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600">💼</span>
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  {language === 'tr' ? 'Canlı Portföyüm' : 'My Live Portfolio'}
                </h3>
                <span className="text-[10px] text-slate-400">Maliyet Takibi, Nakit Defteri & DCA</span>
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {language === 'tr'
                ? 'Varlıklarınızın kâr/zarar oranı, stop-loss mesafesi, 10:00 açılış rozetleri, "📋 Playbook" (kâr alıp alttan toplama planı) ve kademeli DCA yönetimi.'
                : 'Live PnL tracking, distance to stop levels, 10:00 AM opening badges, "📋 Playbook" (scale-out & rebuy blueprint), and automated DCA tranches.'}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => onNavigateToTab('portfolio')}
                className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
              >
                {language === 'tr' ? 'Sayfayı Aç →' : 'Open View →'}
              </button>
            </div>
          </div>

          {/* Card 3: Temettü */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#090e1a] border border-slate-200/80 dark:border-slate-800/80 shadow-xs space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="text-2xl p-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600">💰</span>
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  {language === 'tr' ? 'Temettü Gelirleri' : 'Dividend Tracker'}
                </h3>
                <span className="text-[10px] text-slate-400">Pasif Nakit Akışı & Stopaj Arbitrajı</span>
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {language === 'tr'
                ? 'Yıllık ve aylık temettü takvimi, güvenlik puanları, %10 stopaj tasarruf simülatörü ve doğal dilde soru sorabileceğiniz AI danışmanı.'
                : 'Monthly and annual dividend cashflow calendar, payout safety scores, 10% withholding tax arbitrage modeling, and conversational AI advisor.'}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => onNavigateToTab('dividend')}
                className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
              >
                {language === 'tr' ? 'Sayfayı Aç →' : 'Open View →'}
              </button>
            </div>
          </div>

          {/* Card 4: Kartopu Projeksiyon */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#090e1a] border border-slate-200/80 dark:border-slate-800/80 shadow-xs space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="text-2xl p-2 rounded-xl bg-purple-50 dark:bg-purple-950/60 text-purple-600">🔮</span>
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  {language === 'tr' ? 'Kartopu & Projeksiyon' : 'Snowball & Comparator'}
                </h3>
                <span className="text-[10px] text-slate-400">DRIP Simülatörü & BIST/US Kıyaslama</span>
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {language === 'tr'
                ? 'Temettülerinizi yeniden yatırarak 5, 10, 20 yılda ulaşabileceğiniz servet simülatörü. Midas ABD temettü hisseleriyle BIST hisselerini kıyaslar.'
                : 'Compound growth simulator projecting dividend reinvestment milestones over 5, 10, and 20 years, alongside BIST vs US stock comparisons.'}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => onNavigateToTab('forecast')}
                className="text-xs font-bold text-purple-600 dark:text-purple-400 hover:underline cursor-pointer"
              >
                {language === 'tr' ? 'Sayfayı Aç →' : 'Open View →'}
              </button>
            </div>
          </div>

          {/* Card 5: KAP Bildirimleri */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#090e1a] border border-slate-200/80 dark:border-slate-800/80 shadow-xs space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="text-2xl p-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600">⚡</span>
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  {language === 'tr' ? 'KAP Bildirimleri' : 'KAP Catalysts'}
                </h3>
                <span className="text-[10px] text-slate-400">Canlı Şirket Haberleri & Geri Alımlar</span>
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {language === 'tr'
                ? 'Pay geri alımları (Buybacks), yeni dev sözleşmeler ve temettü kararlarını anında yakalayan canlı KAP akışı ve duygu puanlaması.'
                : 'Real-time crawler highlighting share buybacks, major contract signings, and dividend filings classified via AI sentiment.'}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => onNavigateToTab('catalysts')}
                className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
              >
                {language === 'tr' ? 'Sayfayı Aç →' : 'Open View →'}
              </button>
            </div>
          </div>

          {/* Card 6: Kurumsal Quant Hub */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#090e1a] border border-slate-200/80 dark:border-slate-800/80 shadow-xs space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="text-2xl p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600">🏛️</span>
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  {language === 'tr' ? 'Kurumsal Quant Hub (PRO)' : 'Quant Hub (PRO)'}
                </h3>
                <span className="text-[10px] text-slate-400">Stat-Arb, Eşbütünleşme & Z-Score</span>
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {language === 'tr'
                ? 'Hedge fonların kullandığı çift işlem (Pairs Trading) ve Z-Score spread arbitraj modelleri. Değer, Kalite ve Momentum faktör sıralaması.'
                : 'Statistical arbitrage and cointegration pair trading engine modeling mean-reverting spreads, paired with Value, Quality & Momentum factor ranks.'}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => onNavigateToTab('quant')}
                className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                {language === 'tr' ? 'Sayfayı Aç →' : 'Open View →'}
              </button>
            </div>
          </div>

          {/* Card 7: Strateji Karnesi */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#090e1a] border border-slate-200/80 dark:border-slate-800/80 shadow-xs space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="text-2xl p-2 rounded-xl bg-cyan-50 dark:bg-cyan-950/60 text-cyan-600">📈</span>
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  {language === 'tr' ? 'Strateji Karnesi & Denetim' : 'Strategy Scorecard & Audit'}
                </h3>
                <span className="text-[10px] text-slate-400">1,173+ Geçmiş İşlem & Toparlanma</span>
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {language === 'tr'
                ? 'Geçmiş işlemlerin şeffaf denetim defteri, strateji kazanma oranları, kâr faktörleri, Sharpe oranları ve işlem sonrası toparlanma analizleri.'
                : 'Public audit ledger of 1,173+ historical trades, strategy win rates, profit factors, Sharpe ratios, and post-exit recovery tracking stats.'}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => onNavigateToTab('scorecard')}
                className="text-xs font-bold text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
              >
                {language === 'tr' ? 'Sayfayı Aç →' : 'Open View →'}
              </button>
            </div>
          </div>

          {/* Card 8: Açılış Seansı ORB */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#090e1a] border border-slate-200/80 dark:border-slate-800/80 shadow-xs space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="text-2xl p-2 rounded-xl bg-orange-50 dark:bg-orange-950/60 text-orange-600">🔔</span>
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  {language === 'tr' ? 'Açılış Seansı (ORB)' : 'Opening Range (ORB)'}
                </h3>
                <span className="text-[10px] text-slate-400">15-Dk Koridor & Hacim Kırılımı</span>
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {language === 'tr'
                ? 'Canlı 10:00 seans radarı, 15 dakikalık koridor (10:00–10:15) kırılımları, "💼 Portföyüm" filtreleme çipi ve 1.5x üzeri hacim patlaması takibi.'
                : 'Live 10:00 AM session radar, 15-minute range breakout tracker, "💼 Portföyüm" quick filter chip, and 1.5x volume expansion scanner.'}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                onClick={() => onNavigateToTab('orb')}
                className="text-xs font-bold text-orange-600 dark:text-orange-400 hover:underline cursor-pointer"
              >
                {language === 'tr' ? 'Sayfayı Aç →' : 'Open View →'}
              </button>
            </div>
          </div>

          {/* Card 9: Rehber & SSS */}
          <div className="p-5 rounded-2xl bg-white dark:bg-[#090e1a] border border-slate-200/80 dark:border-slate-800/80 shadow-xs space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="text-2xl p-2 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-600">📖</span>
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  {language === 'tr' ? 'Rehber, Akademi & SSS' : 'Academy & Help Center'}
                </h3>
                <span className="text-[10px] text-slate-400">Tüm Kavramlar & Arama Merkezi</span>
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {language === 'tr'
                ? 'Aradığınız tüm soruların cevapları, kavram rehberi, strateji karşılaştırmaları ve interaktif animasyonlu eğitim adımları.'
                : 'Comprehensive searchable documentation, interactive walkthroughs, strategy glossaries, and step-by-step risk management guides.'}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <span className="text-xs font-bold text-teal-600 dark:text-teal-400">
                {language === 'tr' ? 'Şu An Bu Sayfadasınız' : 'Currently Viewing'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* New Features, Badges & Filters Guide */}
      <div className="bg-white dark:bg-[#090e1a] rounded-3xl p-5 sm:p-8 border border-slate-200/80 dark:border-slate-800/80 shadow-sm space-y-5">
        <div className="pb-3 border-b border-slate-100 dark:border-slate-800">
          <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
            <span>✨</span>
            <span>
              {language === 'tr'
                ? 'Rozetler, Gün İçi Radar ve Yeni Filtreler Rehberi'
                : 'Badges, Intraday Radar & New Filters Guide'}
            </span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {language === 'tr'
              ? 'Sinyal kartları, Günlük Özet ve Temettü ekranlarındaki nesnel veri rozetlerinin ve filtrelerin anlamı'
              : 'What every objective data badge, intraday alert, and quick filter means across Signals, Daily Briefing, and Dividends'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {/* Walkthrough 1: Signals & Badges */}
          <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-[#0F1624] border border-blue-500/25 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <span>🎬</span>
                <span>
                  {language === 'tr'
                    ? '1. Sinyaller, Çoklu Filtreler & Rozetler'
                    : '1. Signals, Multi-Select Filters & Badges'}
                </span>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400">
                WebM
              </span>
            </div>
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950">
              <video
                controls
                muted
                playsInline
                preload="metadata"
                poster="/help-media/signals-tour.png"
                className="w-full max-h-[260px] object-contain"
              >
                <source src="/help-media/signals-tour.webm" type="video/webm" />
                <track kind="subtitles" src="/help-media/signals-tour-tr.vtt" srcLang="tr" label="Türkçe" default={language === 'tr'} />
                <track kind="subtitles" src="/help-media/signals-tour-en.vtt" srcLang="en" label="English" default={language !== 'tr'} />
              </video>
            </div>
            <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
              <li><strong className="text-slate-900 dark:text-white">•</strong> {language === 'tr' ? 'Günlük Özet çubuğundan ⚡ Büyük Gün İçi Hareketler (İlk gözlem HH:MM) ve 10 günlük temettüleri görün.' : 'Track ⚡ Large Intraday Moves (First observed HH:MM) and 10d ex-dividends in Daily Briefing.'}</li>
              <li><strong className="text-slate-900 dark:text-white">•</strong> {language === 'tr' ? 'BIST/US filtrelerini Bugün, Yüksek Güven veya Portföy ile birleştirin; ⚠️ İnce Hacim ve Temel Veri rozetlerini okuyun.' : 'Combine BIST/US with Today, High Conviction, or Owned; review ⚠️ Thin Volume and Fundamental pills.'}</li>
            </ul>
          </div>

          {/* Walkthrough 2: Portfolio & Risk */}
          <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-[#0F1624] border border-emerald-500/25 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <span>🎬</span>
                <span>
                  {language === 'tr'
                    ? '2. Portföy Yönetimi, Stop/Hedef & Senkronizasyon'
                    : '2. Portfolio, Stop/Target & Sync Queue'}
                </span>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                WebM
              </span>
            </div>
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950">
              <video
                controls
                muted
                playsInline
                preload="metadata"
                poster="/help-media/portfolio-tour.png"
                className="w-full max-h-[260px] object-contain"
              >
                <source src="/help-media/portfolio-tour.webm" type="video/webm" />
                <track kind="subtitles" src="/help-media/portfolio-tour-tr.vtt" srcLang="tr" label="Türkçe" default={language === 'tr'} />
                <track kind="subtitles" src="/help-media/portfolio-tour-en.vtt" srcLang="en" label="English" default={language !== 'tr'} />
              </video>
            </div>
            <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
              <li><strong className="text-slate-900 dark:text-white">•</strong> {language === 'tr' ? 'Açık pozisyonların stop-loss, hedef (T0/T1) ve kalan gün sayaçlarını tek ekranda izleyin.' : 'Monitor open positions with live stop-loss, T0/T1 targets, and holding-period countdowns.'}</li>
              <li><strong className="text-slate-900 dark:text-white">•</strong> {language === 'tr' ? 'Mobil bağlantı koparsa emirler güvenle kuyrukta bekler ve oturum yenilenince tek seferde eşitlenir.' : 'Offline or expired-session orders queue safely and sync once via idempotency keys.'}</li>
            </ul>
          </div>

          {/* Walkthrough 3: Dividends & Income */}
          <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-[#0F1624] border border-amber-500/25 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <span>🎬</span>
                <span>
                  {language === 'tr'
                    ? '3. Temettü Verim Dilimleri & Ödeme Sıklığı'
                    : '3. Dividend Yield Brackets & Payout Frequency'}
                </span>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400">
                WebM
              </span>
            </div>
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950">
              <video
                controls
                muted
                playsInline
                preload="metadata"
                poster="/help-media/dividends-tour.png"
                className="w-full max-h-[260px] object-contain"
              >
                <source src="/help-media/dividends-tour.webm" type="video/webm" />
                <track kind="subtitles" src="/help-media/dividends-tour-tr.vtt" srcLang="tr" label="Türkçe" default={language === 'tr'} />
                <track kind="subtitles" src="/help-media/dividends-tour-en.vtt" srcLang="en" label="English" default={language !== 'tr'} />
              </video>
            </div>
            <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
              <li><strong className="text-slate-900 dark:text-white">•</strong> {language === 'tr' ? 'Son 12 ay verimine göre (1–5%, 5–10%, %10+ verim) ve ödeme sıklığına göre (Aylık, Çeyreklik, Yıllık) filtreleyin.' : 'Filter by objective TTM yield brackets (1–5%, 5–10%, 10%+ yield) and cadence (Monthly, Quarterly, Annual).'}</li>
              <li><strong className="text-slate-900 dark:text-white">•</strong> {language === 'tr' ? 'Kesinleşen (Onaylı) ve tahmini temettü takvimlerini BIST ve ABD için ayrı ayrı takip edin.' : 'Track confirmed vs. estimated ex-dates and payment dates across both BIST and US markets.'}</li>
            </ul>
          </div>

          {/* Walkthrough 4: Quant Hub & AI Co-Pilot */}
          <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-[#0F1624] border border-purple-500/25 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <span>🎬</span>
                <span>
                  {language === 'tr'
                    ? '4. Quant Merkezi & AI Co-Pilot Bilanço Analizi'
                    : '4. Quant Hub & AI Co-Pilot Financials'}
                </span>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-purple-500/10 text-purple-600 dark:text-purple-400">
                WebM
              </span>
            </div>
            <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950">
              <video
                controls
                muted
                playsInline
                preload="metadata"
                poster="/help-media/quant-copilot-tour.png"
                className="w-full max-h-[260px] object-contain"
              >
                <source src="/help-media/quant-copilot-tour.webm" type="video/webm" />
                <track kind="subtitles" src="/help-media/quant-copilot-tour-tr.vtt" srcLang="tr" label="Türkçe" default={language === 'tr'} />
                <track kind="subtitles" src="/help-media/quant-copilot-tour-en.vtt" srcLang="en" label="English" default={language !== 'tr'} />
              </video>
            </div>
            <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
              <li><strong className="text-slate-900 dark:text-white">•</strong> {language === 'tr' ? 'Strateji karnelerini, kazanma oranlarını ve piyasa rejimi verilerini inceleyin.' : 'Audit strategy scorecards, win rates, and market regime diagnostics in one view.'}</li>
              <li><strong className="text-slate-900 dark:text-white">•</strong> {language === 'tr' ? 'AI Co-Pilot ile çok yıllık bilanço, rakip karşılaştırması (örn. KO vs PEP) ve TMS-29/UFRS kontrolü yapın.' : 'Ask AI Co-Pilot for multi-year fundamentals, peer comparisons (e.g. KO vs PEP), and accounting quality checks.'}</li>
            </ul>
          </div>

          {/* 1. Signal Quality Badges */}
          <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-[#0F1624] border border-slate-200/80 dark:border-slate-800 space-y-2">
            <div className="font-bold text-sm text-slate-900 dark:text-white">
              {language === 'tr' ? '1. Sinyal Kalite & Likidite Rozetleri' : '1. Signal Quality & Liquidity Badges'}
            </div>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              {language === 'tr'
                ? 'Her sinyal kartında sıralamayı değiştirmeyen iki nesnel veri rozeti bulunur: ⚠️ İnce Hacim (son 20 seans medyan işlem hacmi piyasanın alt %20 diliminde olan hisseler) ve Temel Veri Özeti (ABD için 5/5 Pozitif FCF & 5Y F/K medyanı, BIST için yıllık Net Kâr & ROE — bilanço yoksa nötr gri "Temel Veri Yok").'
                : 'Each signal card shows two objective, non-ranking data-fact badges: ⚠️ Thin Volume (20-session median currency turnover in the bottom 20% of its market) and a Fundamental Snapshot pill (US: Positive FCF 5/5 & P/E below 5Y median; BIST: latest annual Net Income & ROE, or neutral grey "No Financials" when unsynced).'}
            </p>
          </div>

          {/* 2. Large Intraday Moves Radar */}
          <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-[#0F1624] border border-slate-200/80 dark:border-slate-800 space-y-2">
            <div className="font-bold text-sm text-slate-900 dark:text-white">
              {language === 'tr' ? '2. ⚡ Büyük Gün İçi Hareketler (Günlük Özet)' : '2. ⚡ Large Intraday Moves (Daily Briefing)'}
            </div>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              {language === 'tr'
                ? 'Gün sonu strateji sinyallerinden tamamen ayrıdır. BIST seans saatlerinde her 30 dakikada bir güncellenen fiyatlarla ±%4.5 (BIST) ve ±%5.0 (ABD) üzerindeki hareketleri yakalar; portföyünüzdeki hisseleri ilk sırada gösterir ve 30 dakikalık anlık kayıtlardan "İlk gözlem HH:MM" saatini yazar.'
                : 'Strictly separate from EOD trade signals. Uses 30-minute intraday syncs during market hours to flag ±4.5% (BIST) and ±5.0% (US) moves on your holdings and the 50-stock BIST Core Watchlist—prioritizing holdings first and showing "First observed HH:MM" from 7-day rolling snapshots.'}
            </p>
          </div>

          {/* 3. Composable Signal Filters */}
          <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-[#0F1624] border border-slate-200/80 dark:border-slate-800 space-y-2">
            <div className="font-bold text-sm text-slate-900 dark:text-white">
              {language === 'tr' ? '3. Çoklu Sinyal Filtreleri (BIST/US + Etiketler)' : '3. Composable Multi-Select Signal Filters'}
            </div>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              {language === 'tr'
                ? 'Sinyal listesinde artık birden fazla filtreyi aynı anda seçebilirsiniz: örneğin BIST + Bugün veya US + Yüksek Güven + Portföy. Sinyaller tarih (en yeni), güven skoru ve sembol sırasına göre sabit sıralanır.'
                : 'Combine market filters (BIST or US) with one or more toggles (Today, High Conviction, 15m ORB, Owned) simultaneously. Signals are deterministically ordered by date, confidence, and ticker so cards never shuffle across reloads.'}
            </p>
          </div>

          {/* 4. Dividend Yield & Frequency Filters */}
          <div className="p-4 rounded-2xl bg-slate-50/80 dark:bg-[#0F1624] border border-slate-200/80 dark:border-slate-800 space-y-2">
            <div className="font-bold text-sm text-slate-900 dark:text-white">
              {language === 'tr' ? '4. Temettü Verim Dilimleri & Ödeme Sıklığı' : '4. Dividend TTM Yield Brackets & Payout Frequency'}
            </div>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              {language === 'tr'
                ? 'Temettü ekranında hisseleri son 12 ay temettü verimine (1–5%, 5–10%, %10+ verim, Verim Yok) ve ödeme sıklığına (Aylık, Çeyreklik, 6 Aylık, Yıllık, Düzensiz) göre tek tıkla filtreleyebilirsiniz.'
                : 'Filter the Dividend tab by objective trailing-12-month yield brackets (1–5%, 5–10%, 10%+ yield, No yield data) and payout cadence (Monthly, Quarterly, Semi-Annual, Annual, Irregular).'}
            </p>
          </div>
        </div>
      </div>

      {/* Strategy Video Academy (1080p Candlestick Deep Dives — YouTube & Social Ready) */}
      <div className="bg-white dark:bg-[#090e1a] rounded-3xl p-5 sm:p-8 border border-slate-200/80 dark:border-slate-800/80 shadow-sm space-y-5">
        <div className="pb-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
              <span>🎓</span>
              <span>
                {language === 'tr'
                  ? 'Strateji Video Akademisi (1080p Mum Grafikleri)'
                  : 'Strategy Video Academy (1080p Candlestick Deep Dives)'}
              </span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {language === 'tr'
                ? 'Her işlem stratejisinin mum grafiği, hacim, EMA/Bollinger ve giriş-stop-hedef mantığını adım adım anlatan 1080p eğitim videoları'
                : 'Full 1080p animated candlestick walkthroughs explaining setup context, indicators, and exact entry, stop-loss, and target rules'}
            </p>
          </div>
          <span className="text-[10px] font-mono font-bold px-2.5 py-1 rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400">
            1920×1080 · TR/EN CC
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {[
            {
              id: 'strategy-momentum-breakout',
              border: 'border-blue-500/25',
              badge: 'bg-blue-500/10 text-blue-600 dark:text-blue-400',
              titleTr: '1. Momentum Breakout (20 Günlük Kırılım)',
              titleEn: '1. Momentum Breakout (20-Day High)',
              descTr: 'Yükselen EMA200 üzerinde 20 günlük direnç kırılımı, 1.8x+ hacim onayı ve 2.1x R:R hedef yönetimi.',
              descEn: '20-day high breakout above rising EMA200 with 1.8x+ volume confirmation and 2.1x R:R risk management.',
            },
            {
              id: 'strategy-trend-pullback',
              border: 'border-emerald-500/25',
              badge: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
              titleTr: '2. Trend Pullback (EMA20/50 Geri Çekilme)',
              titleEn: '2. Trend Pullback (EMA20/50 Support Bounce)',
              descTr: 'Güçlü yükseliş trendinde düşük hacimli geri çekilme, EMA20 destek dönüşü ve dar stop ile 2.3x R:R.',
              descEn: 'Controlled pullback on light volume to rising EMA20 support, bullish reversal confirmation, and tight 2.3x R:R.',
            },
            {
              id: 'strategy-volatility-squeeze',
              border: 'border-purple-500/25',
              badge: 'bg-purple-500/10 text-purple-600 dark:text-purple-400',
              titleTr: '3. Volatility Squeeze (Bollinger Sıkışması)',
              titleEn: '3. Volatility Squeeze (Bollinger Expansion)',
              descTr: 'Daralan Bollinger Bantlarında biriken enerji, üst bant hacimli kırılımı ve 2.0x volatilite hedefi.',
              descEn: 'Tight Bollinger Band compression followed by high-volume upper-band expansion and 2.0x volatility target.',
            },
            {
              id: 'strategy-rsi2-mean-reversion',
              border: 'border-amber-500/25',
              badge: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
              titleTr: '4. Connors RSI-2 (Ortalamaya Dönüş)',
              titleEn: '4. Connors RSI-2 Snapback (Mean Reversion)',
              descTr: 'EMA200 üzerindeki hissede 3–4 günlük aşırı satım (RSI-2 < 10) tepkisi ve EMA5/EMA10 hızlı kâr alımı.',
              descEn: 'Short-term oversold flush (RSI-2 < 10) inside a long-term uptrend (EMA200) with fast exit back to EMA5/EMA10.',
            },
            {
              id: 'guide-position-sizing',
              border: 'border-cyan-500/25',
              badge: 'bg-cyan-500/10 text-cyan-600 dark:text-cyan-400',
              titleTr: '5. Pozisyon Boyutu & Risk Hesaplayıcı',
              titleEn: '5. Position Sizing & Risk Calculator',
              descTr: 'Sermaye, sabit risk % ve stop mesafesinden tam lot hesabı — tek işlemde aşırı risk almadan sermaye yönetimi.',
              descEn: 'Compute exact share count from capital, fixed risk %, and stop-loss distance so one loss never hurts your account.',
            },
            {
              id: 'guide-market-regime',
              border: 'border-rose-500/25',
              badge: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
              titleTr: '6. Piyasa Rejimi, Düzeltme & Güvenli Mod',
              titleEn: '6. Market Regime, Correction & Safe Mode',
              descTr: 'SPY ve XU100 EMA200 rejimi, üstteki düzeltme uyarı bandı ve türbülans dönemlerinde Güvenli Mod koruması.',
              descEn: 'How SPY & XU100 EMA200 regime detection, the Correction banner, and Safe Mode protect capital in drawdowns.',
            },
            {
              id: 'guide-intraday-orb',
              border: 'border-violet-500/25',
              badge: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
              titleTr: '7. 15m ORB & Gün İçi Hareket Radarı',
              titleEn: '7. 15m ORB & Intraday Surge Radar',
              descTr: 'İlk 15 dakikalık açılış kırılımları, 30 dakikalık ±%4.5 hareket taraması ve "İlk gözlem HH:MM" zaman damgası.',
              descEn: '15-minute opening range breakouts, 30-minute ±4.5% surge scans, and "First observed HH:MM" timestamps.',
            },
            {
              id: 'guide-valuation-bands',
              border: 'border-teal-500/25',
              badge: 'bg-teal-500/10 text-teal-600 dark:text-teal-400',
              titleTr: '8. Değerleme Bantları & Çok Yıllık Bilançolar',
              titleEn: '8. Valuation Bands & Multi-Year Financials',
              descTr: '5 yıllık bölünme düzeltmeli F/K bantları, 5/5 Pozitif FCF ve 430+ BIST şirketi için TMS-29/UFRS kontrolü.',
              descEn: '5-year split-adjusted P/E bands, Positive FCF 5/5, and TMS-29/UFRS fundamentals across 430+ BIST stocks.',
            },
          ].map((vid) => (
            <div key={vid.id} className={`p-4 rounded-2xl bg-slate-50/80 dark:bg-[#0F1624] border ${vid.border} space-y-3`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-sm text-slate-900 dark:text-white">
                  {language === 'tr' ? vid.titleTr : vid.titleEn}
                </div>
                <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${vid.badge}`}>
                  1080p · 52s
                </span>
              </div>
              <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950">
                <video
                  controls
                  muted
                  playsInline
                  preload="metadata"
                  poster={`/help-media/${vid.id}.png`}
                  className="w-full max-h-[280px] object-contain"
                >
                  <source src={`/help-media/${vid.id}.webm`} type="video/webm" />
                  <track kind="subtitles" src={`/help-media/${vid.id}-tr.vtt`} srcLang="tr" label="Türkçe" default={language === 'tr'} />
                  <track kind="subtitles" src={`/help-media/${vid.id}-en.vtt`} srcLang="en" label="English" default={language !== 'tr'} />
                </video>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                {language === 'tr' ? vid.descTr : vid.descEn}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* FAQ Accordion Section */}
      <div className="bg-white dark:bg-[#090e1a] rounded-3xl p-5 sm:p-8 border border-slate-200/80 dark:border-slate-800/80 shadow-sm space-y-6">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white flex items-center gap-2">
              <span>❓</span>
              <span>{language === 'tr' ? 'Sıkça Sorulan Sorular (SSS)' : 'Frequently Asked Questions (FAQ)'}</span>
            </h2>
            <p className="text-xs text-slate-500">
              {language === 'tr' ? 'Kullanıcıların en çok merak ettiği sorular ve detaylı kurumsal açıklamalar' : 'Answers to the most common investing and platform questions'}
            </p>
          </div>
          <span className="text-xs font-mono font-bold text-slate-400">
            {filteredFaqs.length} {language === 'tr' ? 'Konu' : 'Items'}
          </span>
        </div>

        <div className="space-y-3">
          {filteredFaqs.length === 0 ? (
            <div className="p-8 text-center text-slate-400 text-xs">
              {language === 'tr' ? 'Aradığınız kriterlere uygun soru bulunamadı.' : 'No matching questions found.'}
            </div>
          ) : (
            filteredFaqs.map((faq, idx) => {
              const isOpen = expandedFaq === idx;
              return (
                <div
                  key={idx}
                  className={`rounded-2xl border transition-all duration-200 overflow-hidden ${
                    isOpen
                      ? 'bg-blue-50/50 dark:bg-blue-950/20 border-blue-500/50 shadow-xs'
                      : 'bg-slate-50/70 dark:bg-slate-850/40 border-slate-200/80 dark:border-slate-800/80 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setExpandedFaq(isOpen ? null : idx)}
                    className="w-full text-left p-4 sm:p-5 flex items-center justify-between gap-4 cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-base shrink-0">{isOpen ? '📂' : '📁'}</span>
                      <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-tight">
                        {language === 'tr' ? faq.qTr : faq.qEn}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300 hidden sm:inline">
                        {faq.tag}
                      </span>
                      <span className="text-xs text-slate-400 font-bold">{isOpen ? '▲' : '▼'}</span>
                    </div>
                  </button>

                  {isOpen && (
                    <div className="px-4 pb-4 sm:px-5 sm:pb-5 pt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed border-t border-blue-200/40 dark:border-blue-900/40 animate-in fade-in duration-150">
                      <p>{language === 'tr' ? faq.aTr : faq.aEn}</p>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      <RegulatoryDisclaimer variant="full" />
    </div>
  );
}
