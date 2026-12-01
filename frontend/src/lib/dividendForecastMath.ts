/**
 * Dividend Forecasting, DRIP Compounding, and Head-to-Head Comparison Math Engine
 */

import liveDividendSchedulesData from '../data/live_dividend_schedules.json';
import { DividendAsset, MarketCatalyst } from './supabaseClient';
import { calculateBistTPlus2Settlement } from './bistCalendar';
export { calculateBistTPlus2Settlement };

export interface ForecastParams {
  initialCapital: number; // in chosen currency
  monthlyContribution: number; // recurring monthly DCA
  horizonYears: number; // 1, 3, 5, 10, 15, 20
  dripEnabled: boolean; // Reinvest dividends
  initialDividendYield: number; // e.g. 7.5 for 7.5%
  annualDividendGrowthRate: number; // e.g. 8.0 for 8% annual dividend increase
  annualPriceAppreciationRate: number; // e.g. 7.0 for 7% annual capital appreciation
  currency: 'TRY' | 'USD';
}

export interface YearlyForecastPoint {
  year: number;
  portfolioValue: number;
  cumulativeInvested: number;
  annualDividendIncome: number;
  monthlyAverageIncome: number;
  cumulativeDividendsCollected: number;
  yieldOnCost: number; // %
  currentMarketYield: number; // %
  sharesCountApprox: number;
}

export interface SnowballMilestone {
  id: string;
  titleTr: string;
  titleEn: string;
  descriptionTr: string;
  descriptionEn: string;
  achievedYear: number | null; // null if not achieved within horizon
  isAchieved: boolean;
  icon: string;
}

export interface ForecastResult {
  params: ForecastParams;
  yearlyPoints: YearlyForecastPoint[];
  finalPortfolioValue: number;
  totalInvested: number;
  totalDividendsPaid: number;
  finalMonthlyIncome: number;
  finalYieldOnCost: number;
  totalReturnPct: number;
  dividendShareOfTotalReturnPct: number;
  milestones: SnowballMilestone[];
}

export type GrowthScenario = 'conservative' | 'realistic' | 'optimistic';

export interface AssetGrowthProfile {
  symbol: string;
  name: string;
  market: 'BIST' | 'US';
  currency: 'TRY' | 'USD';
  currentPrice: number;
  currentYield: number;
  historical3YrDivCagr: number; // Realized 3-Year CAGR
  historical3YrPriceCagr: number; // Realized 3-Year Price CAGR
  predictedGrowth: {
    conservative: number;
    realistic: number;
    optimistic: number;
  };
  predictedPriceAppreciation: number;
  payoutFrequency: 'Monthly' | 'Quarterly' | 'Semi-Annual' | 'Annual' | 'None';
  payoutRatio: number;
  safetyGrade: 'AAA' | 'AA' | 'A+' | 'A' | 'B+' | 'B' | 'C';
  aiRationaleTr: string;
  aiRationaleEn: string;
}

/**
 * Historical Data & Consensus Predicted Growth Registry
 */
export const MASTER_GROWTH_PROFILES: Record<string, AssetGrowthProfile> = {
  ISMEN: {
    symbol: 'ISMEN',
    name: 'İş Yatırım Menkul Değerler',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 28.78,
    currentYield: 8.55,
    historical3YrDivCagr: 84.6,
    historical3YrPriceCagr: 32.5,
    predictedGrowth: {
      conservative: 14.0,
      realistic: 22.0,
      optimistic: 28.0,
    },
    predictedPriceAppreciation: 15.0,
    payoutFrequency: 'Annual',
    payoutRatio: 58.4,
    safetyGrade: 'A',
    aiRationaleTr: 'Son 3 yılda %80+ üzerinde temettü artışı kaydetti. Sermaye piyasalarındaki rekor hacimler ve kârlılıkla model, önümüzdeki 5 yıl için %22.0 sürdürülebilir yıllık büyüme öngörüyor.',
    aiRationaleEn: 'Delivered +80%+ dividend CAGR over the last 3 years. Given high brokerage ROE and low leverage, the model forecasts a realistic +22.0% annual dividend growth rate.',
  },
  TURSG: {
    symbol: 'TURSG',
    name: 'Türkiye Sigorta',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 5.15,
    currentYield: 7.09,
    historical3YrDivCagr: 55.7,
    historical3YrPriceCagr: 30.3,
    predictedGrowth: {
      conservative: 16.0,
      realistic: 24.0,
      optimistic: 32.0,
    },
    predictedPriceAppreciation: 18.0,
    payoutFrequency: 'Annual',
    payoutRatio: 52.1,
    safetyGrade: 'A',
    aiRationaleTr: 'Teknik kârlılık ve yüksek faiz ortamındaki devasa prim geliri ile 2022-2025 arası %55.7 temettü CAGR gerçekleştirdi. Model %24.0 dengeli büyüme öngörüyor.',
    aiRationaleEn: 'Recorded +55.7% dividend CAGR between 2022-2025 from surging underwriting profits. Model projects a consensus +24.0% sustainable growth trajectory.',
  },
  TUPRS: {
    symbol: 'TUPRS',
    name: 'Tüpraş',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 367.50,
    currentYield: 7.40,
    historical3YrDivCagr: 91.5,
    historical3YrPriceCagr: 50.9,
    predictedGrowth: {
      conservative: 11.0,
      realistic: 17.5,
      optimistic: 24.0,
    },
    predictedPriceAppreciation: 16.0,
    payoutFrequency: 'Semi-Annual',
    payoutRatio: 65.0,
    safetyGrade: 'A',
    aiRationaleTr: 'Rafineri marjlarındaki döngüsel gücü ve yılda iki kez nakit dağıtma disiplini ile geçmişte %90+ CAGR gördü. Önümüzdeki dönem için %17.5 konsensüs büyüme tahmin ediliyor.',
    aiRationaleEn: 'Strategic national refiner with high free cash conversion. Consensus model projects a normalized +17.5% annual dividend growth rate.',
  },
  FROTO: {
    symbol: 'FROTO',
    name: 'Ford Otosan',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 1045.00,
    currentYield: 3.77,
    historical3YrDivCagr: 60.7,
    historical3YrPriceCagr: 28.4,
    predictedGrowth: {
      conservative: 12.0,
      realistic: 19.0,
      optimistic: 26.0,
    },
    predictedPriceAppreciation: 15.0,
    payoutFrequency: 'Semi-Annual',
    payoutRatio: 55.0,
    safetyGrade: 'A+',
    aiRationaleTr: '24 Kasım 2026 Olağanüstü Genel Kurul kararıyla pay başına brüt ₺3.07, net ₺2.6095 nakit kâr payı (toplam ₺10.77 milyar brüt) dağıtımı onaylandı. Ex-date: 26 Kasım 2026, nakit hesaba geçiş: 30 Kasım 2026.',
    aiRationaleEn: 'Approved at the 24 Nov 2026 EGM: gross ₺3.07, net ₺2.6095 per share cash dividend (₺10.77B total). Ex-date: 26 Nov 2026, payment date: 30 Nov 2026.',
  },
  AKBNK: {
    symbol: 'AKBNK',
    name: 'Akbank T.A.Ş.',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 66.90,
    currentYield: 4.73,
    historical3YrDivCagr: 35.0,
    historical3YrPriceCagr: 30.2,
    predictedGrowth: {
      conservative: 10.0,
      realistic: 16.5,
      optimistic: 22.0,
    },
    predictedPriceAppreciation: 14.0,
    payoutFrequency: 'Annual',
    payoutRatio: 28.5,
    safetyGrade: 'A',
    aiRationaleTr: 'Güçlü sermaye yeterlilik rasyosu ve düşük dağıtım oranı (%28.5) sayesinde temettüsünü rahatça artırma kapasitesine sahip. Konsensüs: %16.5 büyüme.',
    aiRationaleEn: 'Fortress capital adequacy ratio and conservative 28.5% payout ratio provide massive buffer for +16.5% projected annual dividend increases.',
  },
  O: {
    symbol: 'O',
    name: 'Realty Income Corporation',
    market: 'US',
    currency: 'USD',
    currentPrice: 55.55,
    currentYield: 5.40,
    historical3YrDivCagr: 5.5,
    historical3YrPriceCagr: 8.8,
    predictedGrowth: {
      conservative: 3.5,
      realistic: 5.2,
      optimistic: 6.8,
    },
    predictedPriceAppreciation: 5.0,
    payoutFrequency: 'Monthly',
    payoutRatio: 74.5,
    safetyGrade: 'A',
    aiRationaleTr: 'S&P 500 Temettü Aristokratı; 25 yılı aşkın süredir her ay kesintisiz temettü artırıyor. Tarihsel %5.5 artış trendine paralel olarak %5.2 reel büyüme öngörülüyor.',
    aiRationaleEn: 'S&P 500 Dividend Aristocrat with 25+ consecutive years of monthly dividend hikes. Model projects steady +5.2% annual growth with 100% payout reliability.',
  },
  VICI: {
    symbol: 'VICI',
    name: 'VICI Properties Inc.',
    market: 'US',
    currency: 'USD',
    currentPrice: 32.46,
    currentYield: 5.35,
    historical3YrDivCagr: 5.6,
    historical3YrPriceCagr: 7.2,
    predictedGrowth: {
      conservative: 4.0,
      realistic: 5.8,
      optimistic: 7.5,
    },
    predictedPriceAppreciation: 6.0,
    payoutFrequency: 'Quarterly',
    payoutRatio: 68.0,
    safetyGrade: 'A',
    aiRationaleTr: 'Caesars ve MGM tesislerinin sahibi olan gayrimenkul devi, enflasyona endeksli kira sözleşmeleriyle yılda ortalama %5.8 temettü artışı sağlıyor.',
    aiRationaleEn: 'Experiential gaming REIT with 100% rent collection and CPI-linked contracts. Predictive model projects +5.8% annual dividend expansion.',
  },
  SCHD: {
    symbol: 'SCHD',
    name: 'Schwab U.S. Dividend Equity ETF',
    market: 'US',
    currency: 'USD',
    currentPrice: 83.10,
    currentYield: 3.65,
    historical3YrDivCagr: 7.0,
    historical3YrPriceCagr: 17.2,
    predictedGrowth: {
      conservative: 6.0,
      realistic: 8.5,
      optimistic: 11.2,
    },
    predictedPriceAppreciation: 8.0,
    payoutFrequency: 'Quarterly',
    payoutRatio: 65.0,
    safetyGrade: 'A+',
    aiRationaleTr: '10 yıllık tarihsel verisinde ortalama %10.5 temettü CAGR yakalayan 100 kaliteli ABD şirketinin sepeti. Model önümüzdeki 5 yıl için %8.5 büyüme öngörüyor.',
    aiRationaleEn: 'Tracks 100 cash-generative US companies with a 10-year historical dividend CAGR around +10%. Predictive model projects a sustainable +8.5% rate.',
  },
  JEPI: {
    symbol: 'JEPI',
    name: 'JPMorgan Equity Premium Income ETF',
    market: 'US',
    currency: 'USD',
    currentPrice: 57.16,
    currentYield: 7.50,
    historical3YrDivCagr: 4.2,
    historical3YrPriceCagr: 10.5,
    predictedGrowth: {
      conservative: 2.5,
      realistic: 4.0,
      optimistic: 5.5,
    },
    predictedPriceAppreciation: 4.0,
    payoutFrequency: 'Monthly',
    payoutRatio: 85.0,
    safetyGrade: 'A',
    aiRationaleTr: 'Yüksek cari nakit akışı sunan opsiyon primi stratejisi. Amacı yüksek temettü artışı değil, yüksek başlangıç verimi (%7.5) ve düzenli aylık nakittir.',
    aiRationaleEn: 'Covered call overlay generates immediate 7.5% cash distributions. Focused on high current payout with steady +4.0% distribution stability.',
  },
  KO: {
    symbol: 'KO',
    name: 'The Coca-Cola Company',
    market: 'US',
    currency: 'USD',
    currentPrice: 68.50,
    currentYield: 3.10,
    historical3YrDivCagr: 5.0,
    historical3YrPriceCagr: 23.1,
    predictedGrowth: {
      conservative: 3.8,
      realistic: 5.0,
      optimistic: 6.2,
    },
    predictedPriceAppreciation: 6.5,
    payoutFrequency: 'Quarterly',
    payoutRatio: 68.0,
    safetyGrade: 'A+',
    aiRationaleTr: '62 yıldır her yıl aralıksız temettü artıran Dividend King. Defansif fiyatlama gücüyle saat gibi işleyen %5.0 öngörülen yıllık temettü artışı.',
    aiRationaleEn: 'Dividend King with 62 consecutive years of dividend hikes. Rock-solid pricing power supports +5.0% projected annual distribution increases.',
  },
  PLD: {
    symbol: 'PLD',
    name: 'Prologis, Inc.',
    market: 'US',
    currency: 'USD',
    currentPrice: 126.94,
    currentYield: 3.25,
    historical3YrDivCagr: 10.5,
    historical3YrPriceCagr: 7.5,
    predictedGrowth: {
      conservative: 6.5,
      realistic: 9.2,
      optimistic: 12.0,
    },
    predictedPriceAppreciation: 7.0,
    payoutFrequency: 'Quarterly',
    payoutRatio: 72.0,
    safetyGrade: 'A',
    aiRationaleTr: 'Dünyanın 1 numaralı lojistik ve e-ticaret depo devi (Amazon, FedEx). Geçmiş 5 yılda çift haneli temettü büyümesi yakaladı; konsensüs %9.2 büyüme.',
    aiRationaleEn: 'Global logistics real estate leader. Secular e-commerce warehouse expansion drives a robust +9.2% projected dividend growth trajectory.',
  },
  VOO: {
    symbol: 'VOO',
    name: 'Vanguard S&P 500 ETF',
    market: 'US',
    currency: 'USD',
    currentPrice: 528.40,
    currentYield: 1.35,
    historical3YrDivCagr: 5.5,
    historical3YrPriceCagr: 22.5,
    predictedGrowth: {
      conservative: 4.5,
      realistic: 6.5,
      optimistic: 8.5,
    },
    predictedPriceAppreciation: 9.0,
    payoutFrequency: 'Quarterly',
    payoutRatio: 45.0,
    safetyGrade: 'A+',
    aiRationaleTr: 'S&P 500 endeksinin tamamı. Düşük başlangıç verimi ancak güçlü sermaye artışı ve şirket kârlarıyla birlikte yıllık ortalama %6.5 temettü artışı.',
    aiRationaleEn: 'Broad US market index. Low starting yield compensated by high total return and steady +6.5% corporate dividend expansion.',
  },
  TRGYO: {
    symbol: 'TRGYO',
    name: 'Torunlar GYO',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 86.70,
    currentYield: 5.20,
    historical3YrDivCagr: 42.5,
    historical3YrPriceCagr: 38.0,
    predictedGrowth: { conservative: 12.0, realistic: 18.0, optimistic: 25.0 },
    predictedPriceAppreciation: 16.0,
    payoutFrequency: 'Annual',
    payoutRatio: 52.0,
    safetyGrade: 'A',
    aiRationaleTr: 'Mall of Istanbul ve prime ofis kuleleri ile yüksek döviz/TL kira nakit akışı. Net Aktif Değerine (NAD) göre yüksek iskonto ve düzenli temettü ödeme geleneği.',
    aiRationaleEn: 'Premier Turkish REIT anchored by Mall of Istanbul and prime commercial towers. Robust CPI-indexed rental income and consistent distribution yield.',
  },
  EKGYO: {
    symbol: 'EKGYO',
    name: 'Emlak Konut GYO',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 13.80,
    currentYield: 4.80,
    historical3YrDivCagr: 35.0,
    historical3YrPriceCagr: 25.0,
    predictedGrowth: { conservative: 10.0, realistic: 16.0, optimistic: 22.0 },
    predictedPriceAppreciation: 14.0,
    payoutFrequency: 'Annual',
    payoutRatio: 48.0,
    safetyGrade: 'A',
    aiRationaleTr: 'Türkiye gayrimenkul sektörünün amiral gemisi. Gelir paylaşımı modeli ile yüksek nakit yaratımı ve yıllık temettü ödemesi.',
    aiRationaleEn: 'Turkey largest REIT with sovereign backing and extensive master-planned development projects.',
  },
  ISGYO: {
    symbol: 'ISGYO',
    name: 'İş GYO',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 18.20,
    currentYield: 5.10,
    historical3YrDivCagr: 38.0,
    historical3YrPriceCagr: 28.0,
    predictedGrowth: { conservative: 11.0, realistic: 17.0, optimistic: 23.0 },
    predictedPriceAppreciation: 15.0,
    payoutFrequency: 'Annual',
    payoutRatio: 50.0,
    safetyGrade: 'A',
    aiRationaleTr: 'İş Bankası grubu kurumsal güvencesi. Kanyon ve prime ticari varlıkların güçlü kira gelirleri.',
    aiRationaleEn: 'Isbank Group commercial property powerhouse with stable corporate tenant rents.',
  },
  ALGYO: {
    symbol: 'ALGYO',
    name: 'Alarko GYO',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 48.60,
    currentYield: 5.60,
    historical3YrDivCagr: 45.0,
    historical3YrPriceCagr: 31.0,
    predictedGrowth: { conservative: 12.0, realistic: 19.0, optimistic: 26.0 },
    predictedPriceAppreciation: 16.0,
    payoutFrequency: 'Annual',
    payoutRatio: 54.0,
    safetyGrade: 'A',
    aiRationaleTr: 'Net nakit pozisyonu yüksek, döviz bazlı turizm/otel varlıkları ile güçlü temettü ödeme kapasitesi.',
    aiRationaleEn: 'Zero debt, FX-earning luxury hotel and resort portfolio providing high dividend safety.',
  },
  OZKGY: {
    symbol: 'OZKGY',
    name: 'Özak GYO',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 11.40,
    currentYield: 4.90,
    historical3YrDivCagr: 36.0,
    historical3YrPriceCagr: 29.0,
    predictedGrowth: { conservative: 10.0, realistic: 16.5, optimistic: 23.0 },
    predictedPriceAppreciation: 15.0,
    payoutFrequency: 'Annual',
    payoutRatio: 46.0,
    safetyGrade: 'A',
    aiRationaleTr: 'Büyükyalı karma projesi ve Ela Excellence Belek oteli ile dengeli kira ve turizm gelirleri.',
    aiRationaleEn: 'Diversified mixed-use and hospitality REIT with recurring free cash generation.',
  },
  RYGYO: {
    symbol: 'RYGYO',
    name: 'Reysaş Lojistik GYO',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 42.10,
    currentYield: 4.50,
    historical3YrDivCagr: 48.0,
    historical3YrPriceCagr: 35.0,
    predictedGrowth: { conservative: 11.0, realistic: 18.0, optimistic: 25.0 },
    predictedPriceAppreciation: 18.0,
    payoutFrequency: 'Annual',
    payoutRatio: 45.0,
    safetyGrade: 'A',
    aiRationaleTr: 'Türkiye lojistik depoculuğunun lideri. E-ticaret büyümesi ve GES çatı güneş enerjisi gelirleri ile istikrarlı nakit akışı.',
    aiRationaleEn: 'Pure-play logistics warehouse and rooftop solar REIT benefiting from e-commerce secular growth.',
  },
  TTRAK: {
    symbol: 'TTRAK',
    name: 'Türk Traktör',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 780.00,
    currentYield: 7.80,
    historical3YrDivCagr: 72.0,
    historical3YrPriceCagr: 45.0,
    predictedGrowth: { conservative: 14.0, realistic: 21.0, optimistic: 28.0 },
    predictedPriceAppreciation: 18.0,
    payoutFrequency: 'Annual',
    payoutRatio: 75.0,
    safetyGrade: 'A+',
    aiRationaleTr: 'BIST temettü şampiyonu; pazar payı %50 üzerinde ve kârının neredeyse tamamını nakit temettü olarak dağıtma geleneğine sahip.',
    aiRationaleEn: 'Market leader in agricultural machinery distributing high payout yields consistently.',
  },
  TOASO: {
    symbol: 'TOASO',
    name: 'Tofaş Türk Otomobil Fabrikası',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 228.00,
    currentYield: 6.40,
    historical3YrDivCagr: 62.0,
    historical3YrPriceCagr: 36.0,
    predictedGrowth: { conservative: 12.0, realistic: 18.5, optimistic: 25.0 },
    predictedPriceAppreciation: 16.0,
    payoutFrequency: 'Annual',
    payoutRatio: 68.0,
    safetyGrade: 'A+',
    aiRationaleTr: 'Stellantis Türkiye entegrasyonu ve güçlü ihracat nakit akışıyla yüksek verimli temettü dağıtıcı.',
    aiRationaleEn: 'Automotive manufacturing powerhouse with top-tier ROIC and generous annual payouts.',
  },
  EREGL: {
    symbol: 'EREGL',
    name: 'Ereğli Demir ve Çelik',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 47.80,
    currentYield: 5.50,
    historical3YrDivCagr: 40.0,
    historical3YrPriceCagr: 22.0,
    predictedGrowth: { conservative: 10.0, realistic: 15.0, optimistic: 22.0 },
    predictedPriceAppreciation: 14.0,
    payoutFrequency: 'Annual',
    payoutRatio: 60.0,
    safetyGrade: 'A',
    aiRationaleTr: 'BIST geleneksel temettü devi. Bingöl peletleme yatırımı ve küresel çelik döngüsünün toparlanmasıyla güçlü temettü potansiyeli.',
    aiRationaleEn: 'Integrated steel champion with high historic payout ratio and long dividend track record.',
  },
  BIMAS: {
    symbol: 'BIMAS',
    name: 'BİM Birleşik Mağazalar',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 485.00,
    currentYield: 3.80,
    historical3YrDivCagr: 48.0,
    historical3YrPriceCagr: 38.0,
    predictedGrowth: { conservative: 12.0, realistic: 18.0, optimistic: 24.0 },
    predictedPriceAppreciation: 18.0,
    payoutFrequency: 'Quarterly',
    payoutRatio: 50.0,
    safetyGrade: 'A+',
    aiRationaleTr: 'Defansif perakende lideri; enflasyondan bağımsız yüksek nakit yaratımı ve her yıl düzenli artan temettü (yılda 3 taksit).',
    aiRationaleEn: 'Defensive discount grocery titan with non-cyclical cash conversion and steady 3-tranche annual hikes.',
  },
  CCOLA: {
    symbol: 'CCOLA',
    name: 'Coca-Cola İçecek',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 68.50,
    currentYield: 3.50,
    historical3YrDivCagr: 52.0,
    historical3YrPriceCagr: 42.0,
    predictedGrowth: { conservative: 14.0, realistic: 20.0, optimistic: 27.0 },
    predictedPriceAppreciation: 20.0,
    payoutFrequency: 'Annual',
    payoutRatio: 45.0,
    safetyGrade: 'A+',
    aiRationaleTr: 'Orta Asya ve Orta Doğu operasyonlarıyla döviz bazlı büyüme. Yüksek özkaynak kârlılığı ve düzenli temettü.',
    aiRationaleEn: 'Regional beverage bottler with high FX-linked export growth and expanding dividend payouts.',
  },
  TCELL: {
    symbol: 'TCELL',
    name: 'Turkcell İletişim Hizmetleri',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 94.20,
    currentYield: 4.20,
    historical3YrDivCagr: 45.0,
    historical3YrPriceCagr: 32.0,
    predictedGrowth: { conservative: 11.0, realistic: 17.5, optimistic: 24.0 },
    predictedPriceAppreciation: 16.0,
    payoutFrequency: 'Semi-Annual',
    payoutRatio: 52.0,
    safetyGrade: 'A',
    aiRationaleTr: 'Telekom sektörünün defansif lideri. ARPU büyümesi ve veri merkezi yatırımlarıyla öngörülebilir nakit akışı (yılda 2 taksit).',
    aiRationaleEn: 'Leading telecoms operator with CPI-indexed recurring revenues and 2 semi-annual tranches.',
  },
  KCHOL: {
    symbol: 'KCHOL',
    name: 'Koç Holding',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 198.50,
    currentYield: 3.60,
    historical3YrDivCagr: 55.0,
    historical3YrPriceCagr: 40.0,
    predictedGrowth: { conservative: 12.0, realistic: 18.0, optimistic: 25.0 },
    predictedPriceAppreciation: 18.0,
    payoutFrequency: 'Annual',
    payoutRatio: 35.0,
    safetyGrade: 'A+',
    aiRationaleTr: 'Tüpraş, Ford Otosan, Tofaş ve Yapı Kredi temettülerinin toplandığı ana holding; güçlü bilanço.',
    aiRationaleEn: 'Premier Turkish conglomerate receiving dividends from industrial leaders.',
  },
  SAHOL: {
    symbol: 'SAHOL',
    name: 'Sabancı Holding',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 92.40,
    currentYield: 3.40,
    historical3YrDivCagr: 44.0,
    historical3YrPriceCagr: 34.0,
    predictedGrowth: { conservative: 11.0, realistic: 17.0, optimistic: 23.0 },
    predictedPriceAppreciation: 17.0,
    payoutFrequency: 'Annual',
    payoutRatio: 30.0,
    safetyGrade: 'A+',
    aiRationaleTr: 'Enerjisa, Akbank ve Çimsa iştirakleriyle yenilenebilir enerji ve bankacılık odaklı temettü motoru.',
    aiRationaleEn: 'Conglomerate with defensive energy infrastructure and banking dividends.',
  },
  SISE: {
    symbol: 'SISE',
    name: 'Türkiye Şişe ve Cam Fabrikaları',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 42.80,
    currentYield: 3.10,
    historical3YrDivCagr: 38.0,
    historical3YrPriceCagr: 26.0,
    predictedGrowth: { conservative: 10.0, realistic: 16.0, optimistic: 22.0 },
    predictedPriceAppreciation: 15.0,
    payoutFrequency: 'Annual',
    payoutRatio: 40.0,
    safetyGrade: 'A',
    aiRationaleTr: 'Dünyanın önde gelen cam üreticisi; döviz gelirleri ve küresel pazar payı ile düzenli temettü.',
    aiRationaleEn: 'Global glass manufacturing leader with diversified export cashflows.',
  },
  PETKM: {
    symbol: 'PETKM',
    name: 'Petkim Petrokimya',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 0.0,
    currentYield: 0.0,
    historical3YrDivCagr: 0.0,
    historical3YrPriceCagr: 15.0,
    predictedGrowth: { conservative: 0.0, realistic: 0.0, optimistic: 0.0 },
    predictedPriceAppreciation: 12.0,
    payoutFrequency: 'None',
    payoutRatio: 0.0,
    safetyGrade: 'C',
    aiRationaleTr: 'Petkim petrokimya döngüsü ve yatırımlar sebebiyle son yıllarda nakit kâr payı dağıtmamaktadır.',
    aiRationaleEn: 'Domestic petrochemical producer. Has not distributed cash dividends in recent years.',
  },
  AEFES: {
    symbol: 'AEFES',
    name: 'Anadolu Efes',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 19.40,
    currentYield: 4.20,
    historical3YrDivCagr: 46.0,
    historical3YrPriceCagr: 32.0,
    predictedGrowth: { conservative: 11.0, realistic: 17.0, optimistic: 23.0 },
    predictedPriceAppreciation: 16.0,
    payoutFrequency: 'Annual',
    payoutRatio: 48.0,
    safetyGrade: 'A',
    aiRationaleTr: 'CCI ana hissedarı ve küresel bira üreticisi; güçlü nakit üretimi.',
    aiRationaleEn: 'Beverage giant owning controlling stake in Coca-Cola Icecek.',
  },
  AGHOL: {
    symbol: 'AGHOL',
    name: 'AG Anadolu Grubu Holding',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 34.20,
    currentYield: 3.20,
    historical3YrDivCagr: 42.0,
    historical3YrPriceCagr: 35.0,
    predictedGrowth: { conservative: 10.0, realistic: 16.5, optimistic: 23.0 },
    predictedPriceAppreciation: 16.0,
    payoutFrequency: 'Annual',
    payoutRatio: 35.0,
    safetyGrade: 'A',
    aiRationaleTr: 'Migros, Anadolu Efes ve Çelik Motor holding çatı şirketi.',
    aiRationaleEn: 'Holding company controlling Migros, Anadolu Efes, and automotive assets.',
  },
  BRSAN: {
    symbol: 'BRSAN',
    name: 'Borusan Mannesmann Boru',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 645.00,
    currentYield: 3.00,
    historical3YrDivCagr: 50.0,
    historical3YrPriceCagr: 45.0,
    predictedGrowth: { conservative: 10.0, realistic: 16.0, optimistic: 22.0 },
    predictedPriceAppreciation: 18.0,
    payoutFrequency: 'Annual',
    payoutRatio: 35.0,
    safetyGrade: 'A',
    aiRationaleTr: 'Kuzey Amerika boru pazarı ve yenilenebilir enerji boruları ile yüksek döviz nakit akışı.',
    aiRationaleEn: 'Pipe and tubing specialist with strategic US acquisition delivering high dollar margins.',
  },
  GARAN: {
    symbol: 'GARAN',
    name: 'Garanti BBVA',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 115.00,
    currentYield: 4.50,
    historical3YrDivCagr: 40.0,
    historical3YrPriceCagr: 32.0,
    predictedGrowth: { conservative: 11.0, realistic: 17.0, optimistic: 23.0 },
    predictedPriceAppreciation: 16.0,
    payoutFrequency: 'Annual',
    payoutRatio: 30.0,
    safetyGrade: 'A+',
    aiRationaleTr: 'BBVA iştiraki özel bankacılık lideri; rekor özkaynak kârlılığı ve düzenli temettü.',
    aiRationaleEn: 'Top-tier private banking franchise backed by BBVA with high return on tangible equity.',
  },
  ISCTR: {
    symbol: 'ISCTR',
    name: 'İş Bankası (C)',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 13.50,
    currentYield: 4.20,
    historical3YrDivCagr: 38.0,
    historical3YrPriceCagr: 30.0,
    predictedGrowth: { conservative: 10.0, realistic: 16.0, optimistic: 22.0 },
    predictedPriceAppreciation: 15.0,
    payoutFrequency: 'Annual',
    payoutRatio: 28.0,
    safetyGrade: 'A+',
    aiRationaleTr: 'Türkiye nin en büyük özel bankası; iştirak temettüleri ve yüksek karşılık oranları.',
    aiRationaleEn: 'Flagship Turkish commercial bank with extensive industrial holding participations.',
  },
  YKBNK: {
    symbol: 'YKBNK',
    name: 'Yapı ve Kredi Bankası',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 28.50,
    currentYield: 4.10,
    historical3YrDivCagr: 36.0,
    historical3YrPriceCagr: 28.0,
    predictedGrowth: { conservative: 10.0, realistic: 16.0, optimistic: 22.0 },
    predictedPriceAppreciation: 15.0,
    payoutFrequency: 'Annual',
    payoutRatio: 28.0,
    safetyGrade: 'A',
    aiRationaleTr: 'Koç Holding iştiraki güçlü perakende bankası; artan temettü dağıtımı.',
    aiRationaleEn: 'Koc Group affiliate bank with expanding dividend payments and retail franchise.',
  },
  HALKB: {
    symbol: 'HALKB',
    name: 'Türkiye Halk Bankası',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 0.0,
    currentYield: 0.0,
    historical3YrDivCagr: 0.0,
    historical3YrPriceCagr: 24.0,
    predictedGrowth: { conservative: 0.0, realistic: 0.0, optimistic: 0.0 },
    predictedPriceAppreciation: 14.0,
    payoutFrequency: 'None',
    payoutRatio: 0.0,
    safetyGrade: 'C',
    aiRationaleTr: 'KOBİ finansmanının lider kamu bankası. BDDK sermaye koruma kuralları çerçevesinde kâr bünyede tutulmakta olup nakit kâr payı dağıtımı yapılmamaktadır.',
    aiRationaleEn: 'State SME lender retaining earnings for capital adequacy under banking regulations.',
  },
  VAKBN: {
    symbol: 'VAKBN',
    name: 'Türkiye Vakıflar Bankası',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 0.0,
    currentYield: 0.0,
    historical3YrDivCagr: 0.0,
    historical3YrPriceCagr: 25.0,
    predictedGrowth: { conservative: 0.0, realistic: 0.0, optimistic: 0.0 },
    predictedPriceAppreciation: 14.0,
    payoutFrequency: 'None',
    payoutRatio: 0.0,
    safetyGrade: 'C',
    aiRationaleTr: 'Kamu bankacılığı alanında güçlü bilanço büyümesi. Sermaye yeterlilik oranlarını korumak amacıyla nakit temettü yerine kâr yedeklere aktarılmaktadır.',
    aiRationaleEn: 'Major public sector bank retaining profits to bolster Tier 1 regulatory capital.',
  },
  KRDMD: {
    symbol: 'KRDMD',
    name: 'Kardemir (D)',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 0.0,
    currentYield: 0.0,
    historical3YrDivCagr: 0.0,
    historical3YrPriceCagr: 15.0,
    predictedGrowth: { conservative: 0.0, realistic: 0.0, optimistic: 0.0 },
    predictedPriceAppreciation: 12.0,
    payoutFrequency: 'None',
    payoutRatio: 0.0,
    safetyGrade: 'C',
    aiRationaleTr: 'Ağır sanayi ve demiryolu rayı üreticisi entegre demir-çelik tesisi. Son dönem genel kurul kararları gereği kâr payı dağıtımı yapılmamaktadır.',
    aiRationaleEn: 'Integrated long steel producer. No cash dividend distribution decided in recent fiscal years by General Assembly.',
  },
  JEPQ: {
    symbol: 'JEPQ',
    name: 'JPMorgan Nasdaq Equity Premium Income ETF',
    market: 'US',
    currency: 'USD',
    currentPrice: 54.30,
    currentYield: 9.10,
    historical3YrDivCagr: 5.0,
    historical3YrPriceCagr: 12.0,
    predictedGrowth: { conservative: 2.0, realistic: 4.0, optimistic: 6.0 },
    predictedPriceAppreciation: 5.0,
    payoutFrequency: 'Monthly',
    payoutRatio: 88.0,
    safetyGrade: 'A',
    aiRationaleTr: 'Nasdaq-100 hisseleri üzerine yazılan opsiyon primleriyle her ay yüksek dolar bazlı temettü nakit akışı.',
    aiRationaleEn: 'High-income Nasdaq-100 covered call strategy generating monthly cash distribution.',
  },
  VNQ: {
    symbol: 'VNQ',
    name: 'Vanguard Real Estate ETF',
    market: 'US',
    currency: 'USD',
    currentPrice: 88.50,
    currentYield: 4.10,
    historical3YrDivCagr: 4.5,
    historical3YrPriceCagr: 8.0,
    predictedGrowth: { conservative: 3.5, realistic: 5.5, optimistic: 7.5 },
    predictedPriceAppreciation: 6.0,
    payoutFrequency: 'Quarterly',
    payoutRatio: 72.0,
    safetyGrade: 'A',
    aiRationaleTr: 'ABD gayrimenkul yatırım ortaklıklarının (REIT) en büyük ve en likit sepeti.',
    aiRationaleEn: 'Largest US REIT index ETF providing diversified real estate dividend yield.',
  },
  VYM: {
    symbol: 'VYM',
    name: 'Vanguard High Dividend Yield ETF',
    market: 'US',
    currency: 'USD',
    currentPrice: 128.20,
    currentYield: 2.95,
    historical3YrDivCagr: 6.0,
    historical3YrPriceCagr: 14.0,
    predictedGrowth: { conservative: 5.0, realistic: 7.2, optimistic: 9.5 },
    predictedPriceAppreciation: 8.0,
    payoutFrequency: 'Quarterly',
    payoutRatio: 55.0,
    safetyGrade: 'A+',
    aiRationaleTr: 'Yüksek temettü verimine sahip 400+ kaliteli ABD şirketi; düşük gider oranı.',
    aiRationaleEn: 'Broad high-dividend US equity basket with conservative payout security.',
  },
  PEP: {
    symbol: 'PEP',
    name: 'PepsiCo, Inc.',
    market: 'US',
    currency: 'USD',
    currentPrice: 172.40,
    currentYield: 3.20,
    historical3YrDivCagr: 7.0,
    historical3YrPriceCagr: 8.5,
    predictedGrowth: { conservative: 5.0, realistic: 7.0, optimistic: 9.0 },
    predictedPriceAppreciation: 7.0,
    payoutFrequency: 'Quarterly',
    payoutRatio: 65.0,
    safetyGrade: 'A+',
    aiRationaleTr: '52 yıldır temettüsünü artıran Dividend King; atıştırmalık ve içecek devinin sarsılmaz nakit akışı.',
    aiRationaleEn: 'Dividend King with 52 consecutive annual payout increases.',
  },
  JNJ: {
    symbol: 'JNJ',
    name: 'Johnson & Johnson',
    market: 'US',
    currency: 'USD',
    currentPrice: 162.80,
    currentYield: 3.30,
    historical3YrDivCagr: 5.8,
    historical3YrPriceCagr: 6.0,
    predictedGrowth: { conservative: 4.5, realistic: 6.0, optimistic: 7.5 },
    predictedPriceAppreciation: 6.5,
    payoutFrequency: 'Quarterly',
    payoutRatio: 60.0,
    safetyGrade: 'AAA',
    aiRationaleTr: 'AAA kredi notuna sahip küresel sağlık ve ilaç devi; 62 yıllık aralıksız temettü artışı.',
    aiRationaleEn: 'Rare AAA-rated balance sheet with 62 consecutive years of dividend hikes.',
  },
  PG: {
    symbol: 'PG',
    name: 'Procter & Gamble Company',
    market: 'US',
    currency: 'USD',
    currentPrice: 171.20,
    currentYield: 2.40,
    historical3YrDivCagr: 6.2,
    historical3YrPriceCagr: 11.0,
    predictedGrowth: { conservative: 4.5, realistic: 6.2, optimistic: 8.0 },
    predictedPriceAppreciation: 7.5,
    payoutFrequency: 'Quarterly',
    payoutRatio: 60.0,
    safetyGrade: 'A+',
    aiRationaleTr: '67 yıldır kesintisiz temettü artıran tüketim ürünleri kralı; yüksek fiyatlama gücü.',
    aiRationaleEn: 'Consumer staples powerhouse with 67 consecutive dividend growth years.',
  },
  MCD: {
    symbol: 'MCD',
    name: 'McDonalds Corporation',
    market: 'US',
    currency: 'USD',
    currentPrice: 302.50,
    currentYield: 2.30,
    historical3YrDivCagr: 8.0,
    historical3YrPriceCagr: 12.0,
    predictedGrowth: { conservative: 5.5, realistic: 7.5, optimistic: 9.5 },
    predictedPriceAppreciation: 8.0,
    payoutFrequency: 'Quarterly',
    payoutRatio: 58.0,
    safetyGrade: 'A+',
    aiRationaleTr: 'Gayrimenkul temelli küresel franchise modeli ve 47 yıllık temettü artış serisi.',
    aiRationaleEn: 'Global franchise and real estate royalty model with 47 years of dividend hikes.',
  },
};

/**
 * Universal Recognized Dividend Tickers for BIST and US
 */
export const KNOWN_DIVIDEND_LIST = Object.keys(MASTER_GROWTH_PROFILES);

/**
 * Known Estimated Dividend Schedules for Exact Month Placement in Raindrop Calendar
 */
export const KNOWN_DIVIDEND_SCHEDULES: Record<string, { exDate: string; payDate: string; month: string }> = {
  ISMEN: { exDate: '2027-03-29', payDate: '2027-04-02', month: 'March / April 2027' },
  TURSG: { exDate: '2027-08-25', payDate: '2027-08-27', month: 'August 2027' },
  TRGYO: { exDate: '2027-05-21', payDate: '2027-05-25', month: 'Mayıs 2027' },
  EKGYO: { exDate: '2027-05-15', payDate: '2027-05-19', month: 'May 2027' },
  ISGYO: { exDate: '2027-04-12', payDate: '2027-04-16', month: 'April 2027' },
  ALGYO: { exDate: '2027-05-08', payDate: '2027-05-12', month: 'May 2027' },
  OZKGY: { exDate: '2027-06-10', payDate: '2027-06-14', month: 'June 2027' },
  RYGYO: { exDate: '2027-07-15', payDate: '2027-07-19', month: 'July 2027' },
  FROTO: { exDate: '2027-03-27', payDate: '2027-03-31', month: 'March 2027' },
  TUPRS: { exDate: '2027-03-28', payDate: '2027-04-01', month: 'March / April 2027' },
  TTRAK: { exDate: '2027-03-25', payDate: '2027-03-29', month: 'March 2027' },
  TOASO: { exDate: '2027-04-04', payDate: '2027-04-08', month: 'April 2027' },
  EREGL: { exDate: '2027-04-16', payDate: '2027-04-20', month: 'April 2027' },
  BIMAS: { exDate: '2026-12-16', payDate: '2026-12-18', month: 'Aralık 2026 (3. Taksit)' },
  CCOLA: { exDate: '2027-05-12', payDate: '2027-05-14', month: 'May 2027' },
  TCELL: { exDate: '2026-12-09', payDate: '2026-12-11', month: 'Aralık 2026 (2. Taksit)' },
  KCHOL: { exDate: '2027-04-24', payDate: '2027-04-28', month: 'April 2027' },
  SAHOL: { exDate: '2027-04-28', payDate: '2027-05-02', month: 'April / May 2027' },
  SISE: { exDate: '2027-05-30', payDate: '2027-06-03', month: 'May / June 2027' },
  AEFES: { exDate: '2027-05-24', payDate: '2027-05-28', month: 'May 2027' },
  AGHOL: { exDate: '2027-05-28', payDate: '2027-06-01', month: 'May / June 2027' },
  BRSAN: { exDate: '2027-04-22', payDate: '2027-04-26', month: 'April 2027' },
  GARAN: { exDate: '2027-03-27', payDate: '2027-03-31', month: 'March 2027' },
  ISCTR: { exDate: '2027-03-30', payDate: '2027-04-03', month: 'March / April 2027' },
  YKBNK: { exDate: '2027-03-29', payDate: '2027-04-02', month: 'March / April 2027' },
  AKBNK: { exDate: '2027-03-26', payDate: '2027-03-30', month: 'March 2027' },
  O: { exDate: '2026-10-30', payDate: '2026-11-13', month: 'Monthly' },
  JEPI: { exDate: '2026-10-31', payDate: '2026-11-06', month: 'Monthly' },
  JEPQ: { exDate: '2026-10-31', payDate: '2026-11-06', month: 'Monthly' },
  VICI: { exDate: '2026-12-18', payDate: '2027-01-08', month: 'January 2027' },
  SCHD: { exDate: '2026-12-10', payDate: '2026-12-15', month: 'December 2026' },
  VOO: { exDate: '2026-12-20', payDate: '2026-12-27', month: 'December 2026' },
  VNQ: { exDate: '2026-12-22', payDate: '2026-12-29', month: 'December 2026' },
  VYM: { exDate: '2026-12-18', payDate: '2026-12-24', month: 'December 2026' },
  KO: { exDate: '2026-12-01', payDate: '2026-12-15', month: 'December 2026' },
  PEP: { exDate: '2026-12-04', payDate: '2027-01-06', month: 'January 2027' },
  JNJ: { exDate: '2026-11-24', payDate: '2026-12-08', month: 'December 2026' },
  PG: { exDate: '2026-10-17', payDate: '2026-11-15', month: 'November 2026' },
  MCD: { exDate: '2026-12-01', payDate: '2026-12-15', month: 'December 2026' },
};

/**
 * Exact Tranche Calendar for Multi-Installment BIST & US Dividend Payers
 */
export interface TrancheSchedule {
  months: number[]; // 0..11
  monthLabels: string[];
  dates: string[];
  ratios: number[];
}

export const KNOWN_DIVIDEND_TRANCHES: Record<string, TrancheSchedule> = {
  BIMAS: {
    months: [5, 8, 11], // June (5), September (8), December (11)
    monthLabels: ['Haziran (1. Taksit)', 'Eylül (2. Taksit)', 'Aralık (3. Taksit)'],
    dates: ['2027-06-18', '2027-09-17', '2026-12-18'],
    ratios: [0.333, 0.333, 0.334]
  },
  TCELL: {
    months: [5, 11], // June (5), December (11)
    monthLabels: ['Haziran (1. Taksit)', 'Aralık (2. Taksit)'],
    dates: ['2027-06-25', '2026-12-11'],
    ratios: [0.5, 0.5]
  },
  FROTO: {
    months: [2, 10], // March (2), November (10)
    monthLabels: ['Mart (1. Taksit)', 'Kasım (2. Taksit)'],
    dates: ['2027-03-27', '2026-11-26'],
    ratios: [0.5, 0.5]
  },
  TTRAK: {
    months: [3, 10], // April (3), November (10)
    monthLabels: ['Nisan (1. Taksit)', 'Kasım (2. Taksit)'],
    dates: ['2027-04-08', '2026-11-28'],
    ratios: [0.5, 0.5]
  },
  DOAS: {
    months: [3, 10], // April (3), November (10)
    monthLabels: ['Nisan (1. Taksit)', 'Kasım (2. Taksit)'],
    dates: ['2027-04-18', '2026-11-20'],
    ratios: [0.5, 0.5]
  },
  TUPRS: {
    months: [3, 8], // April (3), September (8)
    monthLabels: ['Nisan (1. Taksit)', 'Eylül (2. Taksit)'],
    dates: ['2027-04-03', '2026-09-27'],
    ratios: [0.55, 0.45]
  },
  CCOLA: {
    months: [4, 8, 11], // May (4), September (8), December (11)
    monthLabels: ['Mayıs (1. Taksit)', 'Eylül (2. Taksit)', 'Aralık (3. Taksit)'],
    dates: ['2027-05-22', '2027-09-18', '2026-12-19'],
    ratios: [0.333, 0.333, 0.334]
  },
  ISMEN: {
    months: [2, 8], // March (2), September (8)
    monthLabels: ['Mart (1. Taksit)', 'Eylül (2. Taksit)'],
    dates: ['2027-03-29', '2027-09-25'],
    ratios: [0.6, 0.4]
  },
  TRGYO: {
    months: [5, 9], // June (5), October (9)
    monthLabels: ['Haziran (1. Taksit)', 'Ekim (2. Taksit)'],
    dates: ['2027-06-20', '2026-10-20'],
    ratios: [0.5, 0.5]
  }
};

export interface LiveDividendRecord {
  symbol: string;
  ticker: string;
  exDate: string | null;
  payDate: string | null;
  lastDPS: number | null;
  lastDivDate: string | null;
  paymentStatus: 'Estimated' | 'Confirmed';
  isConfirmed: boolean;
  updatedAt?: string;
}

export const LIVE_DIVIDEND_RECORDS: Record<string, LiveDividendRecord> =
  (liveDividendSchedulesData as unknown as Record<string, LiveDividendRecord>) || {};

/**
 * Safely adds N months to a YYYY-MM-DD string, clamping to the last valid day of the target month
 * to prevent date overflow (e.g. 2026-01-31 + 1 month -> 2026-02-28, not 2026-03-03).
 */
export function addMonthsClamped(dateStr: string, months: number): string {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const d = parseInt(parts[2], 10);
  if (isNaN(y) || isNaN(m) || isNaN(d)) return dateStr;

  const totalMonths = y * 12 + (m - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12; // 0-indexed month
  // Determine days in target month using UTC
  const daysInMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const clampedDay = Math.min(d, daysInMonth);

  const mm = String(targetMonth + 1).padStart(2, '0');
  const dd = String(clampedDay).padStart(2, '0');
  return `${targetYear}-${mm}-${dd}`;
}

export function resolveDividendSchedule(symbol: string): {
  exDate: string;
  payDate: string;
  month: string;
  isConfirmed: boolean;
  status: 'Estimated' | 'Confirmed';
  confirmedDPS?: number;
} {
  const cleanSym = symbol.replace('.IS', '').trim().toUpperCase();
  const live = LIVE_DIVIDEND_RECORDS[cleanSym];
  const staticSched = KNOWN_DIVIDEND_SCHEDULES[cleanSym];
  const profile = MASTER_GROWTH_PROFILES[cleanSym];
  const todayStr = new Date().toISOString().slice(0, 10);

  const rawIsConfirmed = Boolean(live?.isConfirmed);

  // If asset is a known non-payer and has no confirmed upcoming dividend, do not fabricate an exDate
  const isNonPayer = (profile?.payoutFrequency === 'None' || profile?.currentYield === 0) && !rawIsConfirmed;
  if (isNonPayer && !staticSched) {
    return {
      exDate: '',
      payDate: '',
      month: 'Belirlenmedi (Dağıtım Yok)',
      isConfirmed: false,
      status: 'Estimated',
      confirmedDPS: undefined,
    };
  }

  let exDate = (live?.isConfirmed && live?.exDate) ? live.exDate : (staticSched?.exDate || '');
  let payDate = (live?.isConfirmed && live?.payDate) ? live.payDate : (staticSched?.payDate || exDate || '');
  let isConfirmed = rawIsConfirmed;
  let confirmedDPS = live?.lastDPS || undefined;
  let isRolledForward = false;

  // Auto-roll forward for periodic payers if recorded date is in the past
  if (exDate && exDate < todayStr) {
    const isMonthly = profile?.payoutFrequency === 'Monthly' || ['O', 'JEPI', 'JEPQ', 'MAIN'].includes(cleanSym);
    const isQuarterly = profile?.payoutFrequency === 'Quarterly';
    const isSemiAnnual = profile?.payoutFrequency === 'Semi-Annual';

    if (isMonthly || isQuarterly || isSemiAnnual) {
      const stepMonths = isMonthly ? 1 : (isQuarterly ? 3 : 6);
      let currentEx = exDate;
      let currentPay = payDate || exDate;

      while (currentEx < todayStr) {
        currentEx = addMonthsClamped(currentEx, stepMonths);
        currentPay = addMonthsClamped(currentPay, stepMonths);
      }

      exDate = currentEx;
      payDate = currentPay;
      isConfirmed = false;
      confirmedDPS = undefined;
      isRolledForward = true;
    }
  }

  const status: 'Estimated' | 'Confirmed' = isConfirmed ? 'Confirmed' : 'Estimated';

  // If live data has confirmed exDate but payDate is null (common for BIST), calculate payDate as exDate + 2 business days
  if (isConfirmed && exDate && !payDate) {
    payDate = calculateBistTPlus2Settlement(exDate);
  }

  // Derive human-readable month
  let month = staticSched?.month;
  if (!month || isConfirmed || (exDate && exDate >= todayStr)) {
    if (payDate || exDate) {
      const d = new Date(payDate || exDate);
      if (!isNaN(d.getTime())) {
        const trMonths = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
        const suffix = staticSched?.month?.includes('Taksit')
          ? ` (${staticSched.month.split('(')[1]}`
          : (isRolledForward ? ' (Tahmini Döngü)' : '');
        month = `${trMonths[d.getMonth()]} ${d.getFullYear()}${suffix}`;
      } else {
        month = staticSched?.month || 'Tarih Belirlenmedi';
      }
    } else {
      month = isConfirmed ? 'Açıklandı' : 'Tarih Belirlenmedi';
    }
  }

  return {
    exDate,
    payDate,
    month,
    isConfirmed,
    status,
    confirmedDPS,
  };
}

/**
 * Calculates month-by-month compound growth with DRIP, recurring contributions, and dividend growth
 */
export function calculateDividendForecast(params: ForecastParams): ForecastResult {
  const {
    initialCapital,
    monthlyContribution,
    horizonYears,
    dripEnabled,
    initialDividendYield,
    annualDividendGrowthRate,
    annualPriceAppreciationRate,
  } = params;

  const totalMonths = horizonYears * 12;
  const monthlyPriceGrowth = Math.pow(1 + annualPriceAppreciationRate / 100, 1 / 12) - 1;

  let currentPortfolioValue = initialCapital;
  let cumulativeInvested = initialCapital;
  let cumulativeDividends = 0;
  let currentSharePrice = 100; // Normalized baseline share price
  let sharesOwned = initialCapital / currentSharePrice;

  const yearlyPoints: YearlyForecastPoint[] = [];

  // Track milestones
  let milestoneSharePerMonthYear: number | null = null;
  let milestoneBasicExpenseYear: number | null = null;
  let milestone10YoCYear: number | null = null;
  let milestone100PrincipalPaybackYear: number | null = null;

  // Initial year 0 point
  const initialAnnualDiv = initialCapital * (initialDividendYield / 100);
  yearlyPoints.push({
    year: 0,
    portfolioValue: Math.round(initialCapital),
    cumulativeInvested: Math.round(initialCapital),
    annualDividendIncome: Math.round(initialAnnualDiv),
    monthlyAverageIncome: Math.round(initialAnnualDiv / 12),
    cumulativeDividendsCollected: 0,
    yieldOnCost: Number(initialDividendYield.toFixed(2)),
    currentMarketYield: Number(initialDividendYield.toFixed(2)),
    sharesCountApprox: Math.round(sharesOwned),
  });

  for (let m = 1; m <= totalMonths; m++) {
    const currentYear = Math.floor((m - 1) / 12);
    // Dividend yield expands with dividend growth
    const dividendGrowthMultiplier = Math.pow(1 + annualDividendGrowthRate / 100, currentYear);
    const effectiveAnnualYield = (initialDividendYield / 100) * dividendGrowthMultiplier;
    const monthlyYield = effectiveAnnualYield / 12;

    // Capital appreciation on existing portfolio
    currentPortfolioValue *= (1 + monthlyPriceGrowth);
    currentSharePrice *= (1 + monthlyPriceGrowth);

    // Monthly contribution
    if (monthlyContribution > 0) {
      currentPortfolioValue += monthlyContribution;
      cumulativeInvested += monthlyContribution;
      sharesOwned += monthlyContribution / currentSharePrice;
    }

    // Monthly dividend payout
    const monthlyDividendPaid = currentPortfolioValue * monthlyYield;
    cumulativeDividends += monthlyDividendPaid;

    // Check Milestone: Monthly dividend buys 1 full share
    if (!milestoneSharePerMonthYear && monthlyDividendPaid >= currentSharePrice) {
      milestoneSharePerMonthYear = Math.ceil(m / 12);
    }

    // Check Milestone: Covers monthly expense ($100 or ₺4,500)
    const thresholdExpense = params.currency === 'USD' ? 100 : 4500;
    if (!milestoneBasicExpenseYear && monthlyDividendPaid >= thresholdExpense) {
      milestoneBasicExpenseYear = Math.ceil(m / 12);
    }

    // DRIP Reinvestment
    if (dripEnabled) {
      currentPortfolioValue += monthlyDividendPaid;
      sharesOwned += monthlyDividendPaid / currentSharePrice;
    }

    // Record yearly checkpoints
    if (m % 12 === 0) {
      const yearNum = m / 12;
      const annualizedDividendIncome = currentPortfolioValue * effectiveAnnualYield;
      const currentYoC = cumulativeInvested > 0 ? (annualizedDividendIncome / cumulativeInvested) * 100 : 0;

      if (!milestone10YoCYear && currentYoC >= 10.0) {
        milestone10YoCYear = yearNum;
      }
      if (!milestone100PrincipalPaybackYear && cumulativeDividends >= cumulativeInvested) {
        milestone100PrincipalPaybackYear = yearNum;
      }

      yearlyPoints.push({
        year: yearNum,
        portfolioValue: Math.round(currentPortfolioValue),
        cumulativeInvested: Math.round(cumulativeInvested),
        annualDividendIncome: Math.round(annualizedDividendIncome),
        monthlyAverageIncome: Math.round(annualizedDividendIncome / 12),
        cumulativeDividendsCollected: Math.round(cumulativeDividends),
        yieldOnCost: Number(currentYoC.toFixed(2)),
        currentMarketYield: Number((effectiveAnnualYield * 100).toFixed(2)),
        sharesCountApprox: Math.round(sharesOwned),
      });
    }
  }

  const finalPoint = yearlyPoints[yearlyPoints.length - 1];
  const totalReturnAmount = (currentPortfolioValue + (dripEnabled ? 0 : cumulativeDividends)) - cumulativeInvested;
  const totalReturnPct = cumulativeInvested > 0 ? (totalReturnAmount / cumulativeInvested) * 100 : 0;
  const divSharePct = totalReturnAmount > 0 ? Math.min(100, Math.max(0, (cumulativeDividends / totalReturnAmount) * 100)) : 0;

  const milestones: SnowballMilestone[] = [
    {
      id: 'm_share_per_month',
      titleTr: 'Kendi Kendini Besleyen Lot (1 Lot / Ay)',
      titleEn: 'Self-Funded Share (1 Share / Month)',
      descriptionTr: 'Aylık temettü ödemeniz cebinizden para çıkmadan her ay 1 tam hisse almaya yetiyor.',
      descriptionEn: 'Monthly dividends automatically purchase 1 full share without out-of-pocket cash.',
      achievedYear: milestoneSharePerMonthYear,
      isAchieved: milestoneSharePerMonthYear !== null,
      icon: '🌱',
    },
    {
      id: 'm_basic_expense',
      titleTr: params.currency === 'USD' ? 'Aylık $100 Fatura Kalkanı' : 'Aylık ₺4.500 Fatura Kalkanı',
      titleEn: params.currency === 'USD' ? '$100/mo Utility Shield' : '₺4,500/mo Utility Shield',
      descriptionTr: 'Pasif nakit akışınız temel bir yaşam masrafınızı veya aboneliklerinizi kalıcı olarak finanse ediyor.',
      descriptionEn: 'Passive dividend flow permanently finances a baseline recurring monthly expense.',
      achievedYear: milestoneBasicExpenseYear,
      isAchieved: milestoneBasicExpenseYear !== null,
      icon: '🛡️',
    },
    {
      id: 'm_10_yoc',
      titleTr: '%10+ Maliyete Göre Verim (YoC)',
      titleEn: '10%+ Yield on Cost (YoC)',
      descriptionTr: 'Başlangıçta yatırdığınız her 100 liranız/dolarınız artık her yıl 10 liranın üzerinde net nakit akıtıyor.',
      descriptionEn: 'Every original capital unit invested yields over 10% in passive annual cash.',
      achievedYear: milestone10YoCYear,
      isAchieved: milestone10YoCYear !== null,
      icon: '🚀',
    },
    {
      id: 'm_100_payback',
      titleTr: 'Sermaye Amortismanı (%100 Geri Ödeme)',
      titleEn: 'Principal Full Payback (100% Risk-Free)',
      descriptionTr: 'Toplanan toplam temettüler cebinizden çıkan toplam anaparayı aştı. Pozisyon artık tamamen bedava!',
      descriptionEn: 'Cumulative dividends collected exceed 100% of invested principal. Free carry compounding!',
      achievedYear: milestone100PrincipalPaybackYear,
      isAchieved: milestone100PrincipalPaybackYear !== null,
      icon: '🏆',
    },
  ];

  return {
    params,
    yearlyPoints,
    finalPortfolioValue: Math.round(currentPortfolioValue),
    totalInvested: Math.round(cumulativeInvested),
    totalDividendsPaid: Math.round(cumulativeDividends),
    finalMonthlyIncome: finalPoint.monthlyAverageIncome,
    finalYieldOnCost: finalPoint.yieldOnCost,
    totalReturnPct: Number(totalReturnPct.toFixed(1)),
    dividendShareOfTotalReturnPct: Number(divSharePct.toFixed(1)),
    milestones,
  };
}

/**
 * Head-to-Head Comparison Math Engine
 */
export interface DividendComparatorAsset {
  symbol: string;
  name: string;
  market: 'BIST' | 'US';
  currency: 'TRY' | 'USD';
  currentPrice: number;
  dividendYield: number; // %
  payoutFrequency: 'Monthly' | 'Quarterly' | 'Semi-Annual' | 'Annual';
  safetyRating: 'A+' | 'A' | 'B+' | 'B';
  payoutRatio: number; // %
  historical3YrCagr: number; // %
  projected5YrYoC: number; // %
  sector: string;
  thesisTr: string;
  thesisEn: string;
}

export const MASTER_COMPARATOR_ASSETS: DividendComparatorAsset[] = [
  {
    symbol: 'ISMEN',
    name: 'İş Yatırım Menkul Değerler',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 28.78,
    dividendYield: 8.55,
    payoutFrequency: 'Annual',
    safetyRating: 'A',
    payoutRatio: 58.4,
    historical3YrCagr: 84.6,
    projected5YrYoC: 15.2,
    sector: 'Sermaye Piyasaları & Aracı Kurum',
    thesisTr: 'Yüksek komisyon & kredi faiz gelirleri ile düzenli yüksek kâr dağıtımı.',
    thesisEn: 'Market leader in Turkish brokerage with superior return on equity and high payout.',
  },
  {
    symbol: 'TURSG',
    name: 'Türkiye Sigorta',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 5.15,
    dividendYield: 7.09,
    payoutFrequency: 'Annual',
    safetyRating: 'A',
    payoutRatio: 52.1,
    historical3YrCagr: 55.7,
    projected5YrYoC: 13.8,
    sector: 'Sigorta & Finans',
    thesisTr: 'Yüksek faiz ortamında devasa teknik kâr & prim büyümesi ile defansif temettü.',
    thesisEn: 'Dominant Turkish non-life insurer benefiting from strong float investment returns.',
  },
  {
    symbol: 'O',
    name: 'Realty Income Corporation',
    market: 'US',
    currency: 'USD',
    currentPrice: 55.55,
    dividendYield: 5.40,
    payoutFrequency: 'Monthly',
    safetyRating: 'A',
    payoutRatio: 74.5,
    historical3YrCagr: 5.5,
    projected5YrYoC: 6.8,
    sector: 'Gayrimenkul (Ticari / Perakende REIT)',
    thesisTr: '"The Monthly Dividend Company" - 25+ yıl kesintisiz aylık temettü aristokratı.',
    thesisEn: 'S&P 500 monthly dividend aristocrat with triple-net lease agreements and 98% occupancy.',
  },
  {
    symbol: 'VICI',
    name: 'VICI Properties Inc.',
    market: 'US',
    currency: 'USD',
    currentPrice: 32.46,
    dividendYield: 5.35,
    payoutFrequency: 'Quarterly',
    safetyRating: 'A',
    payoutRatio: 68.0,
    historical3YrCagr: 5.6,
    projected5YrYoC: 7.4,
    sector: 'Eğlence & Otelcilik (REIT)',
    thesisTr: 'Las Vegas ve ABD genelinde Caesars/MGM tesislerinin gayrimenkul sahibi.',
    thesisEn: 'Premier experiential gaming REIT with 100% rent collection track record and inflation-protected leases.',
  },
  {
    symbol: 'SCHD',
    name: 'Schwab U.S. Dividend Equity ETF',
    market: 'US',
    currency: 'USD',
    currentPrice: 83.10,
    dividendYield: 3.65,
    payoutFrequency: 'Quarterly',
    safetyRating: 'A+',
    payoutRatio: 65.0,
    historical3YrCagr: 7.0,
    projected5YrYoC: 6.2,
    sector: 'Bileşik Büyüyen Temettü Fonu (ETF)',
    thesisTr: 'Midas kullanıcılarının 1 numaralı temettü ETF’i. 100 kaliteli şirketin sepeti.',
    thesisEn: 'The premier US dividend growth ETF tracking the 100 highest quality, cash-generative US companies.',
  },
  {
    symbol: 'JEPI',
    name: 'JPMorgan Equity Premium Income ETF',
    market: 'US',
    currency: 'USD',
    currentPrice: 57.16,
    dividendYield: 7.50,
    payoutFrequency: 'Monthly',
    safetyRating: 'A',
    payoutRatio: 85.0,
    historical3YrCagr: 4.2,
    projected5YrYoC: 8.6,
    sector: 'Opsiyonlu Yüksek Nakit Akışı Fonu',
    thesisTr: 'S&P 500 hisseleri üzerine call opsiyon primi yazarak yüksek aylık dolar geliri sunar.',
    thesisEn: 'Combines low-volatility S&P 500 stocks with covered-call overlay to generate 7-8% monthly USD distributions.',
  },
  {
    symbol: 'TUPRS',
    name: 'Tüpraş',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 367.50,
    dividendYield: 7.40,
    payoutFrequency: 'Semi-Annual',
    safetyRating: 'A',
    payoutRatio: 65.0,
    historical3YrCagr: 91.5,
    projected5YrYoC: 14.8,
    sector: 'Rafineri & Enerji',
    thesisTr: 'Net nakit pozisyonu, güçlü rafineri marjları ve yılda 2 kez temettü alışkanlığı.',
    thesisEn: 'Strategic national refiner with high free cash flow conversion and generous twice-a-year payouts.',
  },
  {
    symbol: 'FROTO',
    name: 'Ford Otosan',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 1045.00,
    dividendYield: 3.77,
    payoutFrequency: 'Semi-Annual',
    safetyRating: 'A+',
    payoutRatio: 55.0,
    historical3YrCagr: 60.7,
    projected5YrYoC: 13.5,
    sector: 'Otomotiv & İhracat',
    thesisTr: 'Romanya Craiova yatırımı ve Avrupa ticari araç liderliği ile büyüme temettüsü.',
    thesisEn: 'Commercial vehicle export powerhouse with decades of consecutive dividend growth.',
  },
  {
    symbol: 'KO',
    name: 'The Coca-Cola Company',
    market: 'US',
    currency: 'USD',
    currentPrice: 68.50,
    dividendYield: 3.10,
    payoutFrequency: 'Quarterly',
    safetyRating: 'A+',
    payoutRatio: 68.0,
    historical3YrCagr: 5.0,
    projected5YrYoC: 4.8,
    sector: 'Tüketim Ürünleri (Dividend King)',
    thesisTr: '62 yıldır kesintisiz temettü artıran dünya devi. Defansif kale.',
    thesisEn: 'Dividend King with 62 consecutive years of dividend hikes and immense global pricing power.',
  },
  {
    symbol: 'PLD',
    name: 'Prologis, Inc.',
    market: 'US',
    currency: 'USD',
    currentPrice: 126.94,
    dividendYield: 3.25,
    payoutFrequency: 'Quarterly',
    safetyRating: 'A',
    payoutRatio: 72.0,
    historical3YrCagr: 10.5,
    projected5YrYoC: 5.5,
    sector: 'Lojistik & Depoculuk (REIT)',
    thesisTr: 'Dünyanın 1 numaralı e-ticaret ve lojistik depo gayrimenkul devi (Amazon, FedEx).',
    thesisEn: 'Global logistics real estate leader benefiting from secular e-commerce warehousing expansion.',
  },
  {
    symbol: 'EKGYO',
    name: 'Emlak Konut GYO',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 13.80,
    dividendYield: 4.80,
    payoutFrequency: 'Annual',
    safetyRating: 'A',
    payoutRatio: 45.0,
    historical3YrCagr: 28.5,
    projected5YrYoC: 8.2,
    sector: 'BIST GYO (Konut & Kentsel Dönüşüm)',
    thesisTr: 'Türkiye gayrimenkul sektörünün amiral gemisi. Kentsel dönüşüm ve TOKİ projeleri katalizörü, %0 stopaj avantajı.',
    thesisEn: 'Flagship Turkish REIT benchmark with government-backed urban renewal pipeline and 0% withholding tax advantage.',
  },
  {
    symbol: 'TRGYO',
    name: 'Torunlar GYO',
    market: 'BIST',
    currency: 'TRY',
    currentPrice: 58.20,
    dividendYield: 5.40,
    payoutFrequency: 'Annual',
    safetyRating: 'A',
    payoutRatio: 50.0,
    historical3YrCagr: 34.0,
    projected5YrYoC: 9.5,
    sector: 'BIST GYO (Ticari & AVM Portföyü)',
    thesisTr: 'Mall of Istanbul ve prime ofis kuleleri ile yüksek döviz/TL kira nakit akışı. Net Aktif Değerine (NAD) göre yüksek iskonto.',
    thesisEn: 'Premier commercial real estate operator with strong recurring rental yields, prime office assets, and substantial NAV discount.',
  },
];

/**
 * Automatically synchronizes and derives DividendAsset items from the user's live Portfolio holdings.
 * Keeps dividend cashflow, upcoming schedules, and annual payout metrics 100% in sync with portfolio trades.
 */
export function deriveDividendsFromPortfolio(
  portfolioList: Array<{
    symbol: string;
    name?: string;
    shares: number;
    entryPrice: number;
    currentPrice: number;
    currency?: string;
    market?: string;
    isDividend?: boolean;
    strategyType?: string;
  }>,
  existingDivs: Array<{
    symbol: string;
    name: string;
    shares: number;
    currentPrice: number | null;
    entryPrice: number;
    currency: string;
    dividendYield: number | null;
    yieldOnCost: number | null;
    annualPayout: number | null;
    monthlyPayout: number | null;
    payoutRatio: number;
    safetyRating: 'A' | 'B' | 'C';
    frequency: string;
    nextExDate?: string;
    nextPaymentDate?: string;
    estimatedNextDPS?: number | null;
    estimatedNextPayout?: number | null;
    payoutMonth?: string;
    paymentStatus?: 'Estimated' | 'Confirmed';
  }> = [],
  divSummaryMap?: Record<string, any> | Map<string, any>
) {
  const existingMap = new Map<string, (typeof existingDivs)[0]>();
  for (const d of existingDivs) {
    existingMap.set(d.symbol.replace('.IS', '').trim().toUpperCase(), d);
  }

  const result: typeof existingDivs = [];

  for (const pos of portfolioList) {
    if (pos.shares <= 0) continue;
    const cleanSym = pos.symbol.replace('.IS', '').trim().toUpperCase();
    const growthProfile = MASTER_GROWTH_PROFILES[cleanSym];
    const existing = existingMap.get(cleanSym);

    // Look up in divSummaryMap (checks cleanSym or cleanSym.IS)
    const divSummary = divSummaryMap instanceof Map 
      ? (divSummaryMap.get(cleanSym) || divSummaryMap.get(`${cleanSym}.IS`))
      : ((divSummaryMap as any)?.[cleanSym] || (divSummaryMap as any)?.[`${cleanSym}.IS`]);

    // Check if asset is a dividend holding:
    // Exclude ONLY if explicitly flagged as an intentional swing trade with no dividend preference
    const isExplicitSwing = pos.isDividend === false && pos.strategyType === 'SWING';
    if (isExplicitSwing) {
      continue;
    }

    const hasLiveDividends = Boolean(
      divSummary && (
        Number(divSummary.trailing_yield_pct) > 0 ||
        Number(divSummary.last_365d_dividend) > 0
      )
    );

    const isExplicitNonPayer = growthProfile?.payoutFrequency === 'None' || growthProfile?.currentYield === 0;

    const isDivAsset = Boolean(
      !isExplicitNonPayer && (
        pos.isDividend === true ||
        pos.strategyType === 'CORE_DIVIDEND' ||
        existing ||
        hasLiveDividends ||
        (growthProfile && growthProfile.currentYield > 0)
      )
    );

    if (!isDivAsset) continue;

    const liveDbPrice = Number(divSummary?.latest_price);
    const rawPrice = (pos.currentPrice > 0 ? pos.currentPrice : null)
      ?? (liveDbPrice > 0 ? liveDbPrice : null)
      ?? null;
    const effectivePrice: number | null = rawPrice;

    const liveYield = Number(divSummary?.trailing_yield_pct);
    const divYield: number | null = (!isNaN(liveYield) && liveYield > 0)
      ? liveYield 
      : (growthProfile?.currentYield !== undefined 
          ? growthProfile.currentYield 
          : (existing?.dividendYield !== undefined && existing?.dividendYield !== null 
              ? existing.dividendYield 
              : null));
    const yoc: number | null = (divYield !== null && effectivePrice !== null && pos.entryPrice > 0)
      ? (effectivePrice * divYield) / pos.entryPrice
      : (divYield === 0 ? 0 : null);

    let annualPayout: number | null = null;
    let monthlyPayout: number | null = null;
    if (divYield === 0) {
      annualPayout = 0;
      monthlyPayout = 0;
    } else if (divYield !== null && effectivePrice !== null && effectivePrice > 0) {
      annualPayout = Number(((pos.shares * effectivePrice * divYield) / 100).toFixed(2));
      monthlyPayout = Number((annualPayout / 12).toFixed(2));
    }

    const frequency = growthProfile?.payoutFrequency || existing?.frequency || (pos.market === 'US' ? 'Quarterly' : 'Annual');
    const payoutRatio = growthProfile?.payoutRatio || existing?.payoutRatio || 50.0;
    const safetyRating = (growthProfile?.safetyGrade?.charAt(0) || existing?.safetyRating || 'A') as 'A' | 'B' | 'C';

    const trancheInfo = KNOWN_DIVIDEND_TRANCHES[cleanSym];
    const freqDiv = trancheInfo ? trancheInfo.months.length : (frequency === 'Monthly' ? 12 : frequency === 'Quarterly' ? 4 : frequency === 'Semi-Annual' ? 2 : 1);
    
    const sched = resolveDividendSchedule(cleanSym);

    const todayStr = new Date().toISOString().slice(0, 10);
    const latestDpsFromDb = Number(divSummary?.latest_dps);
    const hasFreshDbUpcomingDps =
      Boolean(divSummary?.latest_ex_date && divSummary.latest_ex_date >= todayStr) &&
      Number.isFinite(latestDpsFromDb) &&
      latestDpsFromDb > 0;
    let estimatedDPS: number | null = null;
    if (existing?.estimatedNextDPS !== undefined && existing?.estimatedNextDPS !== null) {
      estimatedDPS = existing.estimatedNextDPS;
    } else if (hasFreshDbUpcomingDps) {
      estimatedDPS = Number(latestDpsFromDb.toFixed(4));
    } else if (sched.confirmedDPS && sched.isConfirmed) {
      estimatedDPS = Number(sched.confirmedDPS.toFixed(4));
    } else if (divYield === 0) {
      estimatedDPS = 0;
    } else if (divYield === null) {
      estimatedDPS = null;
    } else if (latestDpsFromDb > 0) {
      estimatedDPS = latestDpsFromDb;
    } else if (effectivePrice !== null && effectivePrice > 0) {
      estimatedDPS = Number(((effectivePrice * (divYield / 100)) / freqDiv).toFixed(4));
    }

    const estimatedNextPayout: number | null = estimatedDPS !== null
      ? Number((pos.shares * estimatedDPS).toFixed(2))
      : null;

    const currentYearMonth = todayStr.slice(0, 7);

    // Candidates for upcoming ex-dates (prefer closest upcoming >= todayStr or currentYearMonth)
    const candidates: Array<{ date: string; payDate: string; isConfirmed: boolean }> = [];
    if (divSummary?.latest_ex_date && divSummary.latest_ex_date >= currentYearMonth) {
      const d = new Date(divSummary.latest_ex_date);
      d.setDate(d.getDate() + 2);
      candidates.push({ date: divSummary.latest_ex_date, payDate: d.toISOString().slice(0, 10), isConfirmed: true });
    }
    if (sched.exDate && sched.exDate >= currentYearMonth) {
      candidates.push({ date: sched.exDate, payDate: sched.payDate || sched.exDate, isConfirmed: sched.isConfirmed });
    }
    if (existing?.nextExDate && existing.nextExDate >= currentYearMonth) {
      candidates.push({ date: existing.nextExDate, payDate: existing.nextPaymentDate || existing.nextExDate, isConfirmed: existing.paymentStatus === 'Confirmed' });
    }
    if (trancheInfo?.dates) {
      for (const td of trancheInfo.dates) {
        if (td >= currentYearMonth) {
          const d = new Date(td);
          d.setDate(d.getDate() + 2);
          candidates.push({ date: td, payDate: d.toISOString().slice(0, 10), isConfirmed: false });
        }
      }
    }

    // Sort to pick earliest upcoming date
    candidates.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    let nextExDate = '';
    let nextPaymentDate = '';
    let isCandidateConfirmed = sched.isConfirmed;

    if (candidates.length > 0) {
      nextExDate = candidates[0].date;
      nextPaymentDate = candidates[0].payDate;
      isCandidateConfirmed = candidates[0].isConfirmed || sched.isConfirmed;
    }

    const payoutMonth = sched.month && sched.month !== 'Belirlenmedi (Dağıtım Yok)'
      ? sched.month
      : (existing?.payoutMonth || (nextExDate ? '' : 'Tarih Belirlenmedi'));
    const paymentStatus = isCandidateConfirmed ? 'Confirmed' : (divYield === 0 || divYield === null ? 'Estimated' : (existing?.paymentStatus || 'Estimated'));

    const displayName = growthProfile?.name || divSummary?.name || (pos.name && pos.name !== cleanSym ? pos.name : (cleanSym === 'TRGYO' ? 'Torunlar GYO' : cleanSym));

    result.push({
      symbol: cleanSym,
      name: displayName,
      shares: pos.shares,
      entryPrice: pos.entryPrice,
      currentPrice: effectivePrice,
      currency: pos.currency || divSummary?.currency || (pos.market === 'US' ? 'USD' : 'TRY'),
      dividendYield: divYield,
      yieldOnCost: yoc !== null ? Number(yoc.toFixed(2)) : null,
      annualPayout: annualPayout,
      monthlyPayout: monthlyPayout,
      payoutRatio: payoutRatio,
      safetyRating: safetyRating,
      frequency: frequency,
      nextExDate: nextExDate,
      nextPaymentDate: nextPaymentDate,
      estimatedNextDPS: estimatedDPS,
      estimatedNextPayout: estimatedNextPayout,
      payoutMonth: payoutMonth,
      paymentStatus: paymentStatus
    });
  }

  return result;
}

/**
 * Derives comprehensive market-wide dividend assets across BIST and US markets,
 * indicating whether the user holds them in their portfolio or not.
 * Ingests live database records from v_dividend_summary to show 100% of real market dividend payers.
 */
export function deriveAllMarketDividends(
  portfolioList: Array<{
    symbol: string;
    shares: number;
    entryPrice: number;
    currentPrice: number;
    currency?: string;
    market?: string;
    name?: string;
  }> = [],
  livePricesMap?: Record<string, number>,
  divSummaryList?: any[]
): DividendAsset[] {
  const portfolioMap = new Map<string, (typeof portfolioList)[0]>();
  for (const pos of portfolioList) {
    if (pos.shares > 0) {
      portfolioMap.set(pos.symbol.replace('.IS', '').trim().toUpperCase(), pos);
    }
  }

  const divSummaryMap = new Map<string, any>();
  if (Array.isArray(divSummaryList)) {
    for (const item of divSummaryList) {
      const sym = (item.symbol || '').replace('.IS', '').trim().toUpperCase();
      if (sym) {
        divSummaryMap.set(sym, item);
      }
    }
  }

  // Combine tickers from live database summary, master profiles, live schedules, and user portfolio
  const allSymbols = Array.from(new Set([
    ...Array.from(divSummaryMap.keys()),
    ...KNOWN_DIVIDEND_LIST,
    ...Object.keys(KNOWN_DIVIDEND_SCHEDULES),
    ...Object.keys(LIVE_DIVIDEND_RECORDS),
    ...portfolioList.map(p => p.symbol.replace('.IS', '').trim().toUpperCase())
  ]));

  const result: DividendAsset[] = [];

  for (const cleanSym of allSymbols) {
    const profile = MASTER_GROWTH_PROFILES[cleanSym];
    const sched = resolveDividendSchedule(cleanSym);
    const held = portfolioMap.get(cleanSym);
    const isHeld = Boolean(held && held.shares > 0);
    const divSummary = divSummaryMap.get(cleanSym);

    const isUS = divSummary?.market === 'US' || (cleanSym.length <= 4 && ['KO', 'O', 'SCHD', 'JEPI', 'JEPQ', 'VICI', 'VOO', 'VNQ', 'VYM', 'PEP', 'JNJ', 'PG', 'MCD', 'PLD', 'AAPL', 'MSFT', 'META', 'NVDA', 'SPY'].includes(cleanSym));
    const market: 'BIST' | 'US' = (divSummary?.market || profile?.market || (isUS ? 'US' : 'BIST')) as 'BIST' | 'US';
    const currency = divSummary?.currency || profile?.currency || (market === 'US' ? 'USD' : 'TRY');

    const livePrice = livePricesMap?.[cleanSym] || livePricesMap?.[`${cleanSym}.IS`];
    const liveDbPrice = Number(divSummary?.latest_price);
    const rawPrice = (livePrice && livePrice > 0 ? livePrice : null)
      ?? (liveDbPrice > 0 ? liveDbPrice : null)
      ?? (held?.currentPrice && held.currentPrice > 0 ? held.currentPrice : null)
      ?? null;
    const effectivePrice: number | null = rawPrice;

    const liveYield = Number(divSummary?.trailing_yield_pct);
    const divYield: number | null = (!isNaN(liveYield) && liveYield > 0)
      ? liveYield 
      : (profile?.currentYield !== undefined ? profile.currentYield : null);

    const shares = isHeld && held ? held.shares : 0;
    const entryPrice = isHeld && held ? held.entryPrice : (effectivePrice ?? 0);
    const yoc: number | null = (divYield !== null && effectivePrice !== null && entryPrice > 0)
      ? (effectivePrice * divYield) / entryPrice
      : (divYield === 0 ? 0 : null);

    const frequency = profile?.payoutFrequency || (market === 'US' ? 'Quarterly' : 'Annual');
    const trancheInfo = KNOWN_DIVIDEND_TRANCHES[cleanSym];
    const freqDiv = trancheInfo ? trancheInfo.months.length : (frequency === 'Monthly' ? 12 : frequency === 'Quarterly' ? 4 : frequency === 'Semi-Annual' ? 2 : 1);

    const todayStrMarket = new Date().toISOString().slice(0, 10);
    const latestDpsFromDb = Number(divSummary?.latest_dps);
    const hasFreshDbUpcomingDps =
      Boolean(divSummary?.latest_ex_date && divSummary.latest_ex_date >= todayStrMarket) &&
      Number.isFinite(latestDpsFromDb) &&
      latestDpsFromDb > 0;
    let estimatedDPS: number | null = null;
    if (hasFreshDbUpcomingDps) {
      estimatedDPS = Number(latestDpsFromDb.toFixed(4));
    } else if (sched.confirmedDPS && sched.isConfirmed) {
      estimatedDPS = Number(sched.confirmedDPS.toFixed(4));
    } else if (divYield === 0) {
      estimatedDPS = 0;
    } else if (divYield === null) {
      estimatedDPS = null;
    } else if (latestDpsFromDb > 0) {
      estimatedDPS = latestDpsFromDb;
    } else if (effectivePrice !== null && effectivePrice > 0) {
      estimatedDPS = Number(((effectivePrice * (divYield / 100)) / freqDiv).toFixed(4));
    }

    let annualPayout: number | null = null;
    let monthlyPayout: number | null = null;
    let estimatedNextPayout: number | null = null;

    if (divYield === 0) {
      annualPayout = 0;
      monthlyPayout = 0;
      estimatedNextPayout = 0;
    } else if (divYield === null) {
      annualPayout = null;
      monthlyPayout = null;
      estimatedNextPayout = null;
    } else if (isHeld) {
      if (effectivePrice !== null && effectivePrice > 0) {
        annualPayout = Number(((shares * effectivePrice * divYield) / 100).toFixed(2));
        monthlyPayout = Number((annualPayout / 12).toFixed(2));
      }
      if (estimatedDPS !== null) {
        estimatedNextPayout = Number((shares * estimatedDPS).toFixed(2));
      }
    } else {
      if (estimatedDPS !== null) {
        annualPayout = Number((100 * estimatedDPS * freqDiv).toFixed(2));
        monthlyPayout = Number((annualPayout / 12).toFixed(2));
        estimatedNextPayout = Number((100 * estimatedDPS).toFixed(2));
      }
    }

    const displayName = profile?.name || divSummary?.name || held?.name || (cleanSym === 'TRGYO' ? 'Torunlar GYO' : cleanSym);
    const safetyRating = (profile?.safetyGrade?.charAt(0) || 'A') as 'A' | 'B' | 'C';
    const payoutRatio = profile?.payoutRatio || 50;

    const todayStr = new Date().toISOString().slice(0, 10);
    const currentYearMonth = todayStr.slice(0, 7);

    // Candidates for upcoming ex-dates (prefer closest upcoming >= todayStr or currentYearMonth)
    const candidates: Array<{ date: string; payDate: string; isConfirmed: boolean }> = [];
    if (divSummary?.latest_ex_date && divSummary.latest_ex_date >= currentYearMonth) {
      const d = new Date(divSummary.latest_ex_date);
      d.setDate(d.getDate() + 2);
      candidates.push({ date: divSummary.latest_ex_date, payDate: d.toISOString().slice(0, 10), isConfirmed: true });
    }
    if (sched.exDate && sched.exDate >= currentYearMonth) {
      candidates.push({ date: sched.exDate, payDate: sched.payDate || sched.exDate, isConfirmed: sched.isConfirmed });
    }
    if (trancheInfo?.dates) {
      for (const td of trancheInfo.dates) {
        if (td >= currentYearMonth) {
          const d = new Date(td);
          d.setDate(d.getDate() + 2);
          candidates.push({ date: td, payDate: d.toISOString().slice(0, 10), isConfirmed: false });
        }
      }
    }

    // Sort to pick earliest upcoming date
    candidates.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    let nextExDate = '';
    let nextPayDate = '';
    let isCandidateConfirmed = sched.isConfirmed;

    if (candidates.length > 0) {
      nextExDate = candidates[0].date;
      nextPayDate = candidates[0].payDate;
      isCandidateConfirmed = candidates[0].isConfirmed || sched.isConfirmed;
    }

    const payoutMonth = sched.month && sched.month !== 'Belirlenmedi (Dağıtım Yok)'
      ? sched.month
      : (nextExDate ? '' : 'Tarih Belirlenmedi');
    const paymentStatus = isCandidateConfirmed ? 'Confirmed' : (divYield === 0 || divYield === null ? 'Estimated' : 'Estimated');

    result.push({
      symbol: cleanSym,
      name: displayName,
      shares: shares,
      entryPrice: entryPrice,
      currentPrice: effectivePrice,
      currency: currency,
      dividendYield: divYield,
      yieldOnCost: yoc !== null ? Number(yoc.toFixed(2)) : null,
      annualPayout: annualPayout,
      monthlyPayout: monthlyPayout,
      payoutRatio: payoutRatio,
      safetyRating: safetyRating,
      frequency: frequency,
      nextExDate: nextExDate,
      nextPaymentDate: nextPayDate,
      estimatedNextDPS: estimatedDPS,
      estimatedNextPayout: estimatedNextPayout,
      payoutMonth: payoutMonth,
      paymentStatus: paymentStatus,
      isHeld: isHeld,
      market: market
    });
  }

  // Sort upcoming dividends chronologically by nextExDate
  result.sort((a, b) => {
    const dateA = a.nextExDate ? new Date(a.nextExDate).getTime() : 9999999999999;
    const dateB = b.nextExDate ? new Date(b.nextExDate).getTime() : 9999999999999;
    return dateA - dateB;
  });

  return result;
}

/**
 * Generates verified market-wide dividend disclosure catalysts for the KAP feed.
 * Computes live yield dynamically from market price when available.
 */
export function generateMarketDividendCatalysts(livePrices?: Record<string, number>): MarketCatalyst[] {
  const confirmedOrHighYield = [
    {
      symbol: 'FROTO',
      market: 'BIST' as const,
      title: 'Ford Otosan (FROTO) Nakit Temettü Dağıtım Kararı',
      details: '24 Kasım 2026 Olağanüstü Genel Kurul onayıyla pay başına brüt ₺3.07, net ₺2.6095 (toplam ₺10.77 milyar brüt) nakit kâr payı dağıtımı kesinleşmiştir. Hak kullanım (Ex-date) tarihi 26 Kasım 2026 (Perşembe), MKK nezdinde hak sahipleri kayıt tarihi 27 Kasım 2026, yatırımcı hesaplarına nakit aktarım tarihi (T+2) 30 Kasım 2026 (Pazartesi) olarak uygulanacaktır.',
      aiTakeaway: 'Hak kazanmak için hissenin en geç 25 Kasım kapanışında portföyde bulunması gerekir; 26 Kasım ex-date ve sonrasında alınan paylar bu temettü hakkını içermez. Cari temettü verimi yaklaşık %3.77 seviyesindedir.',
      exDate: '2026-11-26',
      dps: 2.6095,
      yieldPct: 3.77
    },
    {
      symbol: 'BIMAS',
      market: 'BIST' as const,
      title: 'BİM Mağazalar (BIMAS) 3. Taksit Nakit Temettü Dağıtım Kararı',
      details: 'Yönetim kurulu ve genel kurul onayıyla pay başına net ₺2.50 nakit kâr payı dağıtılacaktır. Hak kullanım (Ex-date) tarihi 16 Aralık 2026, hesaba geçiş 18 Aralık 2026 olarak kesinleşmiştir.',
      aiTakeaway: 'Nakit akışı güçlü perakende devi %0.60 ilave net temettü verimiyle nakit akışını destekliyor.',
      exDate: '2026-12-16',
      dps: 2.50,
      yieldPct: 0.60
    },
    {
      symbol: 'TCELL',
      market: 'BIST' as const,
      title: 'Turkcell İletişim (TCELL) 2. Taksit Nakit Kâr Payı Ödemesi',
      details: 'Pay başına brüt ₺4.00 (net ₺3.40) nakit temettü dağıtımı KAP bildiriminde kesinleşmiştir. Hak kullanım tarihi 9 Aralık 2026, nakit hesaplara aktarım 11 Aralık 2026.',
      aiTakeaway: 'Telekom sektörünün defansif nakit akışı portföy getirisini korur.',
      exDate: '2026-12-09',
      dps: 1.82,
      yieldPct: 1.95
    },
    {
      symbol: 'JNJ',
      market: 'US' as const,
      title: 'Johnson & Johnson (JNJ) Q4 Nakit Temettü Dağıtım Onayı',
      details: 'Yönetim Kurulu pay başına $1.34 çeyreklik nakit temettü ödemesini onayladı. Hak kullanım tarihi (Ex-dividend) 24 Kasım 2026, ödeme günü 8 Aralık 2026.',
      aiTakeaway: '62 yıllık Temettü Kralı (Dividend King) düzenli pasif döviz geliri sağlamayı sürdürüyor.',
      exDate: '2026-11-24',
      dps: 1.34,
      yieldPct: 3.25
    },
    {
      symbol: 'KO',
      market: 'US' as const,
      title: 'The Coca-Cola Company (KO) 4. Çeyrek Nakit Kâr Payı Dağıtımı',
      details: 'Düzenli çeyreklik pay başına $0.53 net nakit temettü dağıtımı onaylandı. Hak kullanım (Ex-date) 1 Aralık 2026, ödeme 15 Aralık 2026.',
      aiTakeaway: 'Küresel tüketim devi defansif bilanço gücüyle pasif gelir yaratıyor.',
      exDate: '2026-12-01',
      dps: 0.53,
      yieldPct: 3.10
    },
    {
      symbol: 'MCD',
      market: 'US' as const,
      title: 'McDonald\'s Corporation (MCD) Çeyreklik Temettü Artışı Bildirimi',
      details: 'Pay başına $1.86 çeyreklik nakit kâr payı dağıtılacaktır. Hak kullanım tarihi 1 Aralık 2026, hesaplara aktarım tarihi 15 Aralık 2026.',
      aiTakeaway: 'Gayrimenkul ve franchise gelir modeliyle güçlü temettü sürdürülebilirliği.',
      exDate: '2026-12-01',
      dps: 1.86,
      yieldPct: 2.50
    },
    {
      symbol: 'O',
      market: 'US' as const,
      title: 'Realty Income (O) Aylık Düzenli Nakit Temettü Dağıtımı',
      details: 'Aylık temettü şirketi Realty Income, pay başına $0.2720 aylık nakit temettü bildirdi. Hak kullanım tarihi 30 Ekim 2026, hesaba geçiş 13 Kasım 2026.',
      aiTakeaway: 'Her ay düzenli nakit akışı üreten REIT lideri %5.40 yıllık verim sunuyor.',
      exDate: '2026-10-30',
      dps: 0.272,
      yieldPct: 5.40
    },
    {
      symbol: 'AKBNK',
      market: 'BIST' as const,
      title: 'Akbank T.A.Ş. (AKBNK) 2026/2027 Kâr Dağıtım Öngörüsü & Takvimi',
      details: 'Banka yönetiminin kâr dağıtım politikası çerçevesinde pay başına tahmini ₺2.2018 - ₺3.165 nakit temettü öngörülmektedir. Tahmini hak kullanım Mart 2027.',
      aiTakeaway: 'Güçlü sermaye yeterlilik oranı ve yüksek kâr faktörü temettü güvenilirliğini A seviyesinde tutuyor.',
      exDate: '2027-03-26',
      dps: 2.20,
      yieldPct: 4.73
    },
    {
      symbol: 'ISMEN',
      market: 'BIST' as const,
      title: 'İş Yatırım Menkul Değerler (ISMEN) Yüksek Temettü Verimi Bildirimi',
      details: 'Tarihsel %80+ kâr dağıtım oranıyla pay başına tahmini ₺3.166 net nakit kâr payı öngörülmektedir. Tahmini hak kullanım Nisan 2027.',
      aiTakeaway: 'BIST genelinde %8.55 ile en yüksek temettü verimi ve 1 numaralı temettü büyüme skoruna sahip.',
      exDate: '2027-04-01',
      dps: 3.17,
      yieldPct: 8.55
    },
    {
      symbol: 'TRGYO',
      market: 'BIST' as const,
      title: 'Torunlar GYO (TRGYO) GYO Stopaj Muafiyetiyle Kâr Payı Dağıtımı',
      details: 'Mall of Istanbul ve ticari kira gelirlerinden pay başına tahmini ₺5.00 net temettü öngörülmektedir. GYO kanunu gereği %0 stopaj avantajı mevcuttur.',
      aiTakeaway: 'Sıfır stopaj avantajı ile brüt tutarın %100\'ü yatırımcıya net nakit olarak geçer.',
      exDate: '2027-05-21',
      dps: 5.00,
      yieldPct: 5.40
    },
    {
      symbol: 'FROTO',
      market: 'BIST' as const,
      title: 'Ford Otosan (FROTO) 2027 Bahar Kâr Payı Dağıtım Öngörüsü',
      details: 'Avrupa ihracat lideri Ford Otosan pay başına tahmini ₺3.64 - ₺4.20 temettü dağıtacaktır. Tahmini hak kullanım Mart 2027 son haftası.',
      aiTakeaway: 'Otomotiv ihracat şampiyonunda istikrarlı temettü devamlılığı.',
      exDate: '2027-03-27',
      dps: 3.64,
      yieldPct: 3.25
    },
    {
      symbol: 'TOASO',
      market: 'BIST' as const,
      title: 'Tofaş Türk Otomobil (TOASO) Nakit Kâr Payı Dağıtım Projeksiyonu',
      details: 'Pay başına tahmini ₺20.00 yüksek nakit temettü projeksiyonu. Tahmini hak kullanım Nisan 2027 başı.',
      aiTakeaway: '%7.76 net temettü verimi ile otomotiv sektöründeki en yüksek nakit verimini sunuyor.',
      exDate: '2027-04-04',
      dps: 20.00,
      yieldPct: 7.76
    }
  ];

  return confirmedOrHighYield.map((item, idx) => {
    const livePrice = livePrices ? (livePrices[item.symbol] || livePrices[`${item.symbol}.IS`]) : undefined;
    const computedYield = (livePrice && livePrice > 0 && item.dps > 0)
      ? Number(((item.dps / livePrice) * 100).toFixed(2))
      : item.yieldPct;

    return {
      id: `cat-div-${item.symbol.toLowerCase()}-${idx}`,
      symbol: item.symbol,
      market: item.market,
      category: 'KAP_DIVIDEND',
      title: item.title,
      details: item.details,
      aiVerdict: 'Bullish' as const,
      aiTakeaway: item.aiTakeaway,
      impactScore: computedYield >= 5.0 ? 9.2 : 8.5,
      publishedAt: new Date(Date.now() - idx * 3600 * 1000 * 4).toISOString()
    };
  });
}

