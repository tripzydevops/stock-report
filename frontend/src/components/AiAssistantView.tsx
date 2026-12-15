'use client';

import React, { useState, useRef, useEffect, useMemo } from 'react';
import Link from 'next/link';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import RegulatoryDisclaimer from './RegulatoryDisclaimer';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useAiChatThreads } from '../hooks/useAiChatThreads';

interface SourceCitation {
  title: string;
  source: string;
  url?: string;
  published?: string;
}

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  toolsExecuted?: string[];
  sources?: SourceCitation[];
  verifiedTickers?: Record<string, string>;
}

interface AiAssistantViewProps {
  onSelectTicker?: (symbol: string) => void;
  compact?: boolean;
}

const TICKER_PATTERN = /^[A-Z]{2,5}(\.IS)?$/;
const NON_TICKER_ACRONYMS = new Set([
  'DCA', 'EMA', 'RSI', 'ATR', 'ORB', 'TRY', 'USD', 'EUR', 'BIST', 'ETF', 'ETFS',
  'BDC', 'BDCS', 'REIT', 'REITS', 'NAV', 'ROE', 'ROA', 'EPS', 'PE', 'PB', 'PEG',
  'DCF', 'FCF', 'BUY', 'SELL', 'HOLD', 'STOP', 'LOSS', 'HIGH', 'LOW', 'ALL',
  'NEW', 'PRO', 'API', 'SQL', 'RLS', 'KAP', 'TCMB', 'FED', 'GDP', 'CPI', 'FOMC',
  'YTD', 'TTM', 'YOY', 'QOQ', 'SEC', 'AI', 'US', 'TR', 'UK', 'EU', 'FX', 'PNL',
]);

export default function AiAssistantView({ onSelectTicker, compact = false }: AiAssistantViewProps = {}) {
  const { language } = useLanguage();
  const { user, session, isAdmin } = useAuth();
  const isEn = language === 'en';
  const [copilotV3OptIn, setCopilotV3OptIn] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = localStorage.getItem('marketpulse_copilot_v3_optin');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem('marketpulse_copilot_v3_optin', copilotV3OptIn ? '1' : '0');
    } catch {}
  }, [copilotV3OptIn]);

  const [guestId, setGuestId] = useState<string>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('marketpulse_guest_user_id') || 'default_user';
    }
    return 'default_user';
  });

  useEffect(() => {
    if (typeof window !== 'undefined' && !user?.id) {
      let stored = localStorage.getItem('marketpulse_guest_user_id');
      if (!stored) {
        stored = 'guest_' + Math.random().toString(36).substring(2, 9);
        try {
          localStorage.setItem('marketpulse_guest_user_id', stored);
        } catch {}
      }
      setGuestId(stored);
    }
  }, [user?.id]);

  const activeUserId = user?.id || guestId;

  const storageKey = `marketpulse_ai_chat_messages_${activeUserId}`;
  const draftKey = `marketpulse_ai_chat_draft_${activeUserId}`;

  const defaultWelcomeMessage: Message = useMemo(() => ({
    id: 'welcome',
    role: 'assistant',
    content: isEn
      ? "Hello! I am your **Autonomous Market & Portfolio Copilot**. You can ask me anything freely—querying our **internal Supabase database** (44+ dividend schedules, 146+ ORB session setups, holdings), retrieving **live external financial news**, or conducting **6-month forward-looking scenario modeling** on any stock."
      : "Merhaba! Ben **Piyasa & Portföy AI Asistanınızım**. Doğal dille dilediğiniz soruyu sorabilirsiniz—**Supabase veritabanımıza** (44+ temettü takvimi, 146+ ORB açılış seansı, portföy), **canlı harici finans haberlerine** ve hisselerin **6 aylık ileriye dönük senaryo modellerine** anında erişip analiz edebilirim.",
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  }), [isEn]);

  // Load persisted chat messages from localStorage
  const [messages, setMessages] = useState<Message[]>([defaultWelcomeMessage]);
  const [inputQuery, setInputQuery] = useState('');
  const [isHydrated, setIsHydrated] = useState(false);

  // Restore saved messages from localStorage ONLY for signed-out guests
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        if (!session?.user?.id) {
          const saved = localStorage.getItem(storageKey);
          if (saved) {
            const parsed = JSON.parse(saved);
            if (Array.isArray(parsed) && parsed.length > 0) {
              setMessages(parsed);
            } else {
              setMessages([defaultWelcomeMessage]);
            }
          } else {
            setMessages([defaultWelcomeMessage]);
          }
        } else {
          // Signed-in users always start on a clean blank chat; past threads live in 💬
          setMessages([defaultWelcomeMessage]);
        }

        const savedDraft = localStorage.getItem(draftKey);
        if (savedDraft) {
          setInputQuery(savedDraft);
        }
      } catch (err) {
        console.warn('Failed to restore chat from localStorage:', err);
      } finally {
        setIsHydrated(true);
      }
    }
  }, [storageKey, draftKey, defaultWelcomeMessage]);

  // Persist messages whenever they update
  useEffect(() => {
    if (isHydrated && typeof window !== 'undefined') {
      try {
        localStorage.setItem(storageKey, JSON.stringify(messages));
      } catch (err) {
        console.warn('Failed to save chat to localStorage:', err);
      }
    }
  }, [messages, storageKey, isHydrated]);

  // Persist draft query
  useEffect(() => {
    if (isHydrated && typeof window !== 'undefined') {
      try {
        if (inputQuery) {
          localStorage.setItem(draftKey, inputQuery);
        } else {
          localStorage.removeItem(draftKey);
        }
      } catch (err) {
        console.warn('Failed to save draft query:', err);
      }
    }
  }, [inputQuery, draftKey, isHydrated]);
  const [isLoading, setIsLoading] = useState(false);
  const [showThreadsBar, setShowThreadsBar] = useState(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const skipNextThreadLoadRef = useRef<string | null>(null);
  const signedInUserId = session?.user?.id || null;
  const {
    threads,
    activeThreadId,
    setActiveThreadId,
    loadThreadMessages,
    createThread,
    renameThread,
    deleteThread,
    deleteMessage,
    persistMessage,
    importLegacyLocalStorageOnce,
  } = useAiChatThreads(signedInUserId);

  // One-time idempotent import of legacy localStorage messages on login
  useEffect(() => {
    if (!signedInUserId || !isHydrated) return;
    const nonWelcome = messages.filter((m) => m.id !== 'welcome');
    if (nonWelcome.length > 0) {
      importLegacyLocalStorageOnce(nonWelcome);
    }
  }, [signedInUserId, isHydrated]);

  // Load messages whenever active Supabase thread changes (skip when we just auto-created it mid-send)
  useEffect(() => {
    if (!signedInUserId || !activeThreadId) return;
    if (skipNextThreadLoadRef.current === activeThreadId) {
      skipNextThreadLoadRef.current = null;
      return;
    }
    let cancelled = false;
    loadThreadMessages(activeThreadId).then((loaded) => {
      if (cancelled) return;
      if (loaded.length > 0) {
        setMessages(loaded);
      } else {
        setMessages([defaultWelcomeMessage]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [signedInUserId, activeThreadId, loadThreadMessages, defaultWelcomeMessage]);

  const handleStopStreaming = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
  };
  const [aiQuota, setAiQuota] = useState<{
    used: number;
    limit: number;
    remaining: number;
    resetAt: string;
    planTier?: string;
  } | null>(null);
  const [quotaAlert, setQuotaAlert] = useState<{
    kind: 'quota' | 'paused';
    message: string;
    resetAt?: string;
  } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const headers: Record<string, string> = {};
    if (session?.access_token) {
      headers.Authorization = `Bearer ${session.access_token}`;
    }
    fetch('/api/me/entitlements', { headers })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data?.usage?.ai) return;
        setAiQuota({
          used: Number(data.usage.ai.used || 0),
          limit: Number(data.usage.ai.limit || 10),
          remaining: Number(data.usage.ai.remaining ?? 0),
          resetAt: String(data.usage.ai.resetAt || ''),
          planTier: data.plan?.displayName || data.plan?.tier || 'FREE',
        });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [session?.access_token]);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const scrollToBottom = (force = false) => {
    const el = chatScrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    if (force || nearBottom) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isLoading]);

  // Auto-grow textarea height smoothly up to 144px
  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(ta.scrollHeight, 144)}px`;
  }, [inputQuery]);

  const handleCopyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(id);
      setTimeout(() => setCopiedMsgId((prev) => (prev === id ? null : prev)), 1500);
    } catch {}
  };

  const handleRegenerateLast = async () => {
    if (isLoading) return;
    const lastIdx = messages.length - 1;
    if (lastIdx < 1 || messages[lastIdx].role !== 'assistant') return;
    const previousReply = messages[lastIdx];
    const historyWithoutLastReply = messages.slice(0, lastIdx);
    const lastUser = [...historyWithoutLastReply].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;

    setIsLoading(true);
    scrollToBottom(true);

    const chatHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (session?.access_token) {
      chatHeaders.Authorization = `Bearer ${session.access_token}`;
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    let accumulatedText = '';
    let capturedTools: string[] = [];
    let capturedSources: SourceCitation[] = [];
    let replacedInUi = false;

    try {
      const response = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: chatHeaders,
        signal: controller.signal,
        body: JSON.stringify({
          messages: historyWithoutLastReply.map((m) => ({ role: m.role, content: m.content })),
          language,
          stream: true,
        }),
      });
      if (!response.ok || !response.body) {
        // Keep previousReply intact on failure
        return;
      }

      const assistantId = (Date.now() + 1).toString();
      const ts = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      replacedInUi = true;
      setMessages([
        ...historyWithoutLastReply,
        { id: assistantId, role: 'assistant', content: '', timestamp: ts, toolsExecuted: [], sources: [] },
      ]);

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let currentEvent = 'token';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (line.startsWith('event:')) currentEvent = line.slice(6).trim();
          else if (line.startsWith('data:')) {
            try {
              const parsed = JSON.parse(line.slice(5).trim());
              if (currentEvent === 'meta') {
                capturedTools = parsed.toolsExecuted || [];
                capturedSources = parsed.sourcesUsed || [];
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === assistantId ? { ...m, toolsExecuted: capturedTools, sources: capturedSources } : m
                  )
                );
              } else if (currentEvent === 'token' && parsed.text) {
                accumulatedText += parsed.text;
                setMessages((prev) =>
                  prev.map((m) => (m.id === assistantId ? { ...m, content: accumulatedText } : m))
                );
              }
            } catch {}
          }
        }
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        console.error('Regenerate failed:', err);
      }
      if (replacedInUi && !accumulatedText.trim()) {
        // Restore previous reply if aborted or failed before any token arrived
        setMessages([...historyWithoutLastReply, previousReply]);
      }
    } finally {
      abortControllerRef.current = null;
      setIsLoading(false);
      // Save new reply FIRST, then delete old reply only if save succeeded
      if (signedInUserId && activeThreadId && accumulatedText.trim()) {
        const savedId = await persistMessage(
          activeThreadId,
          'assistant',
          accumulatedText,
          capturedTools,
          capturedSources
        );
        if (savedId) {
          setMessages((prev) =>
            prev.map((m, idx) => (idx === prev.length - 1 && m.role === 'assistant' ? { ...m, id: savedId } : m))
          );
          await deleteMessage(previousReply.id);
        }
      }
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const query = inputQuery.trim();
    if (!query || isLoading) return;
    executeSend(query);
  };

  const handleQuickChipClick = (chipQuery: string) => {
    if (isLoading) return;
    setInputQuery(chipQuery);
    setTimeout(() => {
      executeSend(chipQuery);
    }, 50);
  };

  const executeSend = async (queryText: string) => {
    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: queryText,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInputQuery('');
    setIsLoading(true);
    scrollToBottom(true);

    try {
      // Check for autonomous multi-agent reasoning request
      const isMultiAgent = /multi[- ]?agent|çoklu ajan|ajanlar/i.test(queryText);
      if (isMultiAgent) {
        const match = queryText.toUpperCase().match(/\b(FROTO|TURSG|THYAO|ISMEN|EREGL|TUPRS|AKBNK|GARAN|ASELS|BIMAS|SOKM|MGROS|PETKM|AAPL|MSFT|NVDA)\b/);
        const targetSym = match ? match[1] : 'FROTO';

        let userProfile = {
          is_cold_start: true,
          lifestyle_archetype: 'balanced_compounder',
          risk_tolerance: 'moderate',
          account_size_try: 300000.0
        };
        try {
          const raw = localStorage.getItem('market_pulse_user_profile');
          if (raw) {
            const parsed = JSON.parse(raw);
            userProfile = { ...userProfile, ...parsed };
          }
        } catch {}

        const aiHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
        if (session?.access_token) {
          aiHeaders.Authorization = `Bearer ${session.access_token}`;
        }

        const maRes = await fetch('/api/assistant/multi-agent-analyze', {
          method: 'POST',
          headers: aiHeaders,
          body: JSON.stringify({
            symbol: targetSym,
            user_profile: userProfile
          })
        });

        if (maRes.ok) {
          const maData = await maRes.json();
          if (maData?.aiUsage) {
            setAiQuota((prev) => ({ ...prev, ...maData.aiUsage }));
            setQuotaAlert(null);
          }
          const rec = maData.recommendation;
          const formattedReply = isEn ? `### 🧠 Autonomous Multi-Agent Recommendation: **${rec.symbol}**
**Overall Verdict:** \`${rec.overall_verdict}\` (Conviction: **${rec.conviction_score}/10**)  
**Time Horizon:** ${rec.time_horizon}

> **Executive Summary:** ${rec.executive_summary}

---

#### 🔍 1. ScreenerAgent (Technical Momentum & Trend)
- **Trend Stage:** ${rec.screener_agent.trend_stage}
- **EMA Alignment:** ${rec.screener_agent.ema_alignment}
- **RSI Status:** ${rec.screener_agent.rsi_status}
- **Volume Ratio:** ${rec.screener_agent.volume_surge_ratio}x (Confirmed: ${rec.screener_agent.volume_confirmed ? '✅' : '❌'})
- **15m ORB Opening Bias:** ${rec.screener_agent.orb_bias}

#### 💰 2. DividendSafetyAgent (Income & KAP Schedule)
- **Dividend Status:** ${rec.dividend_agent.is_dividend_payer ? `Paying %${rec.dividend_agent.annual_yield_pct} yield` : 'No Payout (CapEx Growth)'}
- **Payout Safety Score:** ${rec.dividend_agent.payout_safety_score}/100
- **KAP Calendar Verified:** ${rec.dividend_agent.kap_schedule_verified ? '✅ Verified Regulatory Schedule' : 'ℹ️ Estimated from Historical Consistency'}

#### 🛡️ 3. RiskGuardAgent (ATR Stop Loss & Position Sizing)
- **Current Price:** ₺${rec.risk_agent.current_price}
- **Suggested ATR Stop:** ₺${rec.risk_agent.suggested_stop_loss} (-%${rec.risk_agent.stop_loss_pct})
- **Target Price:** ₺${rec.risk_agent.target_price} (1:${rec.risk_agent.risk_reward_ratio} Asymmetric R:R)
- **Position Allocation:** ${rec.risk_agent.suggested_position_shares} shares (~₺${rec.risk_agent.suggested_position_value.toLocaleString()})
- **Regime Approval:** ${rec.risk_agent.regime_approved ? '✅ Approved' : '⚠️ Defensive sizing applied'}

---

#### 💡 Why This Was Recommended (Cold-Start Resolution):
${rec.why_recommended.map((w: string) => `- ${w}`).join('\n')}

#### ⚠️ Key Risk Factors:
${rec.key_risks.map((k: string) => `- ${k}`).join('\n')}
` : `### 🧠 Otonom Çoklu Ajan Karar Raporu: **${rec.symbol}**
**Genel Karar:** \`${rec.overall_verdict}\` (Güven Skoru: **${rec.conviction_score}/10**)  
**Vade:** ${rec.time_horizon}

> **Yönetici Özeti:** ${rec.executive_summary}

---

#### 🔍 1. ScreenerAgent (Teknik Tarama & Trend)
- **Trend Evresi:** ${rec.screener_agent.trend_stage}
- **Ortalama Uyumu:** ${rec.screener_agent.ema_alignment}
- **RSI Göstergesi:** ${rec.screener_agent.rsi_status}
- **Hacim Katsayısı:** ${rec.screener_agent.volume_surge_ratio}x (Hacim Onayı: ${rec.screener_agent.volume_confirmed ? '✅ Var' : '❌ Yok'})
- **15dk ORB Açılış Yönü:** ${rec.screener_agent.orb_bias}

#### 💰 2. DividendSafetyAgent (Temettü Güvencesi & KAP)
- **Temettü Durumu:** ${rec.dividend_agent.is_dividend_payer ? `%${rec.dividend_agent.annual_yield_pct} Yıllık Verim` : 'Temettü Dağıtmıyor (Büyüme/CapEx Yatırımı)'}
- **Sürdürülebilirlik Puanı:** ${rec.dividend_agent.payout_safety_score}/100
- **KAP Takvim Doğrulaması:** ${rec.dividend_agent.kap_schedule_verified ? '✅ Resmi Takvim Onaylı' : 'ℹ️ Tarihsel Politika Tahmini'}

#### 🛡️ 3. RiskGuardAgent (ATR Stop Loss & Pozisyon Boyutlandırma)
- **Piyasa Fiyatı:** ₺${rec.risk_agent.current_price}
- **Önerilen ATR Stop-Loss:** ₺${rec.risk_agent.suggested_stop_loss} (-%${rec.risk_agent.stop_loss_pct})
- **Hedef Fiyat:** ₺${rec.risk_agent.target_price} (1:${rec.risk_agent.risk_reward_ratio} Asimetrik Risk/Kazanç)
- **Önerilen Pozisyon:** ${rec.risk_agent.suggested_position_shares} Adet (~₺${rec.risk_agent.suggested_position_value.toLocaleString()})
- **Piyasa Rejimi Uyumu:** ${rec.risk_agent.regime_approved ? '✅ Normal Boyutlandırma' : '⚠️ Savunma Modu (%50 Boyutlandırma)'}

---

#### 💡 Neden Bu Öneri Yapıldı? (Cold-Start Çözümü):
${rec.why_recommended.map((w: string) => `- ${w}`).join('\n')}

#### ⚠️ Temel Risk Faktörleri:
${rec.key_risks.map((k: string) => `- ${k}`).join('\n')}
`;

          const assistantMessage: Message = {
            id: (Date.now() + 1).toString(),
            role: 'assistant',
            content: formattedReply,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            toolsExecuted: ['ScreenerAgent', 'DividendSafetyAgent', 'RiskGuardAgent', 'SynthesisAgent'],
            sources: [
              {
                title: 'MarketPulse Layer 2 Multi-Agent Engine',
                source: 'Autonomous Reasoning Framework',
                published: 'Canlı Çalışma'
              }
            ],
          };

          setMessages((prev) => [...prev, assistantMessage]);
          setIsLoading(false);
          return;
        }
      }

      let response: Response | null = null;
      let lastError: any = null;
      const chatHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
      if (session?.access_token) {
        chatHeaders.Authorization = `Bearer ${session.access_token}`;
      }

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        response = await fetch('/api/assistant/chat', {
          method: 'POST',
          headers: chatHeaders,
          signal: controller.signal,
          body: JSON.stringify({
            messages: [...messages, userMessage].map((m) => ({
              role: m.role,
              content: m.content,
            })),
            language,
            stream: true,
            ...(isAdmin ? { copilotV3: copilotV3OptIn } : {}),
          }),
        });
      } catch (fetchErr: any) {
        if (fetchErr?.name === 'AbortError') {
          return;
        }
        lastError = fetchErr;
      }

      if (!response || !response.ok) {
        let serverErrorMsg = '';
        if (response) {
          try {
            const errJson = await response.json();
            if (errJson?.error) serverErrorMsg = String(errJson.error);
            if (response.status === 429) {
              setQuotaAlert({
                kind: 'quota',
                message: serverErrorMsg || 'Monthly AI Copilot quota reached.',
                resetAt: errJson?.resetAt ? String(errJson.resetAt) : undefined,
              });
              setAiQuota((prev) =>
                prev
                  ? { ...prev, remaining: 0, used: Number(errJson?.usedThisPeriod ?? prev.limit) }
                  : null
              );
            } else if (response.status === 503) {
              setQuotaAlert({
                kind: 'paused',
                message: serverErrorMsg || 'AI Copilot is temporarily paused by administrator.',
              });
            }
          } catch {}
        }
        throw lastError || new Error(serverErrorMsg || `API returned ${response?.status || 'network error'}`);
      }

      // Ensure Supabase thread exists & persist user message before calling the model
      let currentThreadId = activeThreadId;
      if (signedInUserId) {
        if (!currentThreadId) {
          const created = await createThread(userMessage.content);
          currentThreadId = created?.id || null;
          if (currentThreadId) {
            skipNextThreadLoadRef.current = currentThreadId;
          }
        }
        if (currentThreadId) {
          await persistMessage(currentThreadId, 'user', userMessage.content);
        }
      }

      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('text/event-stream') && response.body) {
        const assistantId = (Date.now() + 1).toString();
        const ts = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        setMessages((prev) => [
          ...prev,
          { id: assistantId, role: 'assistant', content: '', timestamp: ts, toolsExecuted: [], sources: [] },
        ]);

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let currentEvent = 'token';
        let accumulatedText = '';
        let capturedTools: string[] = [];
        let capturedSources: SourceCitation[] = [];

        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() || '';

            for (const rawLine of lines) {
              const line = rawLine.trim();
              if (line.startsWith('event:')) {
                currentEvent = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                const payloadStr = line.slice(5).trim();
                if (!payloadStr) continue;
                try {
                  const parsed = JSON.parse(payloadStr);
                  if (currentEvent === 'meta') {
                    capturedTools = parsed.toolsExecuted || [];
                    capturedSources = parsed.sourcesUsed || [];
                    const capturedTickers =
                      parsed.verifiedTickers && typeof parsed.verifiedTickers === 'object'
                        ? (parsed.verifiedTickers as Record<string, string>)
                        : undefined;
                    setMessages((prev) =>
                      prev.map((m) =>
                        m.id === assistantId
                          ? {
                              ...m,
                              toolsExecuted: capturedTools,
                              sources: capturedSources,
                              verifiedTickers: capturedTickers,
                            }
                          : m
                      )
                    );
                  } else if (currentEvent === 'token' && parsed.text) {
                    accumulatedText += parsed.text;
                    setMessages((prev) =>
                      prev.map((m) => (m.id === assistantId ? { ...m, content: accumulatedText } : m))
                    );
                  }
                } catch {}
              }
            }
          }
        } catch (streamErr: any) {
          if (streamErr?.name !== 'AbortError') throw streamErr;
        } finally {
          abortControllerRef.current = null;
          if (signedInUserId && currentThreadId && accumulatedText.trim()) {
            const savedId = await persistMessage(
              currentThreadId,
              'assistant',
              accumulatedText,
              capturedTools,
              capturedSources
            );
            if (savedId) {
              setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, id: savedId } : m)));
            }
          }
        }
      } else {
        const data = await response.json();
        if (data?.aiUsage) {
          setAiQuota((prev) => ({ ...prev, ...data.aiUsage }));
          setQuotaAlert(null);
        }
        const replyText = data.content || data.reply || (isEn ? 'Analysis complete.' : 'Analiz tamamlandı.');
        const assistantMessage: Message = {
          id: (Date.now() + 1).toString(),
          role: 'assistant',
          content: replyText,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          toolsExecuted: data.toolsExecuted || data.tools_executed || [],
          sources: data.sourcesUsed || data.sources_used || [],
        };
        setMessages((prev) => [...prev, assistantMessage]);
        if (signedInUserId && currentThreadId) {
          const savedId = await persistMessage(
            currentThreadId,
            'assistant',
            replyText,
            assistantMessage.toolsExecuted,
            assistantMessage.sources
          );
          if (savedId) {
            setMessages((prev) => prev.map((m) => (m.id === assistantMessage.id ? { ...m, id: savedId } : m)));
          }
        }
      }
    } catch (err: unknown) {
      console.error('Failed to get response from AI Assistant:', err);
      const errorMessage: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: isEn
          ? `⚠️ Unable to retrieve real-time data: ${(err instanceof Error ? err.message : String(err))}. Please verify network connection.`
          : `⚠️ Veri alınırken bir aksaklık oluştu: ${(err instanceof Error ? err.message : String(err))}. Lütfen bağlantınızı kontrol edin.`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const handleClearHistory = () => {
    const confirmText = isEn
      ? 'Are you sure you want to clear your conversation history and start a new chat?'
      : 'Sohbet geçmişinizi temizleyip yeni bir sohbet başlatmak istediğinize emin misiniz?';
    if (!window.confirm(confirmText)) return;

    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(storageKey);
        localStorage.removeItem(draftKey);
      } catch (err) {
        console.warn('Failed to clear storage:', err);
      }
    }

    setMessages([
      {
        id: 'welcome_reset',
        role: 'assistant',
        content: isEn
          ? "Conversation reset. How can I assist your market analysis today?"
          : "Sohbet geçmişi temizlendi. Bugün hangi hisse, temettü takvimi veya seans verisini analiz etmek istersiniz?",
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      },
    ]);
    setInputQuery('');
  };

  const getToolDisplayName = (toolKey: string) => {
    switch (toolKey) {
      case 'get_portfolio_risk_summary':
        return isEn ? '🛡️ Portfolio & Risk Desk' : '🛡️ Portföy & Risk Masası';
      case 'get_active_trade_signals':
        return isEn ? '🎯 Active Trade Signals' : '🎯 Aktif Al-Sat Sinyalleri';
      case 'get_ticker_deep_dive':
        return isEn ? '🔎 Ticker Deep Dive & KAP' : '🔎 Hisse Detayı & KAP Katalizörleri';
      case 'get_market_regime_benchmarks':
        return isEn ? '🌐 Market Regime' : '🌐 Piyasa Rejimi';
      case 'get_superinvestor_picks':
        return isEn ? '🏆 Superinvestor Strategies' : '🏆 Süperyatırımcı Stratejileri';
      case 'get_dividend_calendar':
        return isEn ? '💰 Dividend Calendar' : '💰 Temettü Takvimi';
      case 'screen_assets':
        return isEn ? '🔍 Market Screener' : '🔍 Piyasa Taraması';
      case 'tool_query_dividends':
        return isEn ? '📊 Supabase Dividend Database' : '📊 Supabase Temettü Veritabanı (44 Varlık)';
      case 'tool_analyze_morning_orb_session':
        return isEn ? '⚡ 15-min ORB Session Scanner' : '⚡ 15dk ORB Açılış Seans Analizi (146 Hisse)';
      case 'tool_fetch_live_news':
        return isEn ? '📰 Live Financial News & KAP' : '📰 Canlı Finans Haberleri & KAP Bildirimleri';
      case 'tool_get_stock_profile':
        return isEn ? '🏛️ Quantitative Stock Factors' : '🏛️ Şirket Temel & Teknik Faktörleri';
      case 'tool_generate_six_month_outlook':
        return isEn ? '🔮 6-Month Forward-Looking Model' : '🔮 6 Aylık Senaryo & Volatilite Modeli';
      case 'ScreenerAgent':
        return isEn ? '🔍 ScreenerAgent (Stage 2 & ORB)' : '🔍 ScreenerAgent (Teknik Tarama & ORB)';
      case 'DividendSafetyAgent':
        return isEn ? '💰 DividendSafetyAgent (KAP & Yield)' : '💰 DividendSafetyAgent (KAP & Temettü Güvencesi)';
      case 'RiskGuardAgent':
        return isEn ? '🛡️ RiskGuardAgent (ATR Stop & Sizing)' : '🛡️ RiskGuardAgent (ATR Stop & Boyutlandırma)';
      case 'SynthesisAgent':
        return isEn ? '🧠 SynthesisAgent (Gemini 2.5 Brain)' : '🧠 SynthesisAgent (Gemini 2.5 & Cold-Start Sentezi)';
      default:
        return `🔧 ${toolKey}`;
    }
  };

  return (
    <div
      className={
        compact
          ? 'flex flex-col h-full min-h-0 w-full'
          : 'flex flex-col h-[calc(100dvh-130px)] md:h-[calc(100vh-140px)] max-w-5xl mx-auto w-full px-2 sm:px-4'
      }
    >
      {/* Top Banner / System Status (Ultra-compact single bar when inside mobile/side drawer) */}
      {compact ? (
        <div className="flex items-center justify-between gap-2 px-2 py-1.5 mb-1.5 rounded-xl bg-slate-900/70 border border-slate-800 shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            {signedInUserId && (
              <button
                type="button"
                onClick={() => setShowThreadsBar((v) => !v)}
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-200 border border-slate-700 shrink-0 cursor-pointer"
                title={isEn ? 'Toggle chat threads' : 'Sohbet geçmişi'}
              >
                💬 {threads.length}
              </button>
            )}
            <span className="text-[10px] text-emerald-400 font-semibold truncate">
              💾 {signedInUserId ? (isEn ? 'Cloud' : 'Bulut') : (isEn ? 'Local' : 'Yerel')}
            </span>
            {aiQuota && (
              <span
                data-testid="ai-quota-pill"
                className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border shrink-0 ${
                  aiQuota.remaining <= 0
                    ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                    : 'bg-sky-500/10 text-sky-400 border-sky-500/25'
                }`}
              >
                {aiQuota.remaining}/{aiQuota.limit}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              if (signedInUserId) {
                setActiveThreadId(null);
                setMessages([defaultWelcomeMessage]);
                setShowThreadsBar(false);
              } else {
                handleClearHistory();
              }
            }}
            className="text-[11px] px-2 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 font-semibold shrink-0 cursor-pointer"
            title={isEn ? 'Start a fresh chat' : 'Yeni sohbet başlat'}
          >
            ✨ {isEn ? 'New' : 'Yeni'}
          </button>
        </div>
      ) : (
      <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 sm:p-4 mb-2 rounded-2xl bg-gradient-to-r from-blue-900/30 via-purple-900/20 to-gray-900/40 border border-gray-200 dark:border-gray-800 shadow-sm backdrop-blur-sm shrink-0">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          {signedInUserId && (
            <button
              type="button"
              onClick={() => setShowThreadsBar((v) => !v)}
              className="px-2 py-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700 shrink-0"
              title={isEn ? 'Toggle chat threads' : 'Sohbet geçmişi'}
            >
              💬 {threads.length}
            </button>
          )}
          <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-2xl bg-gradient-to-tr from-blue-600 to-purple-600 flex items-center justify-center text-lg sm:text-xl shadow-md shadow-blue-500/20 shrink-0">
            🤖
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="text-xs sm:text-base font-extrabold text-gray-900 dark:text-white truncate">
                {isEn ? 'Market & Portfolio Copilot' : 'Piyasa & Portföy Asistanı'}
              </h2>
              <span className="hidden md:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 shrink-0">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                {isEn ? 'Connected: Supabase DB + Live News + ORB' : 'Bağlı: Supabase DB + Canlı Haberler + ORB'}
              </span>
            </div>
            <p className="hidden sm:block text-[11px] text-gray-500 dark:text-gray-400 truncate">
              {isEn
                ? 'Open queries across all stocks, morning sessions, dividend calendars, and 6-month outlooks'
                : 'Tüm hisseler, sabah seansı, temettü takvimleri ve 6 aylık projeksiyonlar için serbest sorgu alanı'}
            </p>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                <span>💾</span>
                <span>{signedInUserId ? (isEn ? 'Cloud Synced' : 'Bulutta Kayıtlı') : (isEn ? 'Local' : 'Yerel')}</span>
              </span>
              {aiQuota && (
                <>
                  <span className="text-[10px] text-gray-400">·</span>
                  <span
                    data-testid="ai-quota-pill"
                    className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                      aiQuota.remaining <= 0
                        ? 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                        : 'bg-sky-500/10 text-sky-400 border-sky-500/25'
                    }`}
                  >
                    {aiQuota.remaining}/{aiQuota.limit} left
                  </span>
                </>
              )}
              {isAdmin && (
                <>
                  <span className="text-[10px] text-gray-400">·</span>
                  <button
                    type="button"
                    onClick={() => setCopilotV3OptIn((v) => !v)}
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded border transition-colors cursor-pointer ${
                      copilotV3OptIn
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-slate-800/80 text-slate-400 border-slate-700 hover:text-white'
                    }`}
                    title="Admin feature flag: toggle Copilot v3 native tool calling"
                  >
                    ⚡ v3 {copilotV3OptIn ? 'ON' : 'OFF'}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        <button
          onClick={() => {
            if (signedInUserId) {
              setActiveThreadId(null);
              setMessages([defaultWelcomeMessage]);
              setShowThreadsBar(false);
            } else {
              handleClearHistory();
            }
          }}
          className="text-xs px-2.5 py-1.5 rounded-xl border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-300 font-medium transition-colors flex items-center gap-1 cursor-pointer shrink-0"
          title={isEn ? 'Start a fresh chat' : 'Yeni sohbet başlat'}
        >
          <span>✨</span>
          <span className="hidden sm:inline">{isEn ? 'New Chat' : 'Yeni Sohbet'}</span>
        </button>
      </div>
      )}

      {signedInUserId && showThreadsBar && (
        <div className="mb-2 p-2.5 rounded-xl bg-slate-900/90 border border-slate-800 flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={async () => {
              const t = await createThread(isEn ? 'New Chat' : 'Yeni Sohbet');
              if (t) {
                setMessages([defaultWelcomeMessage]);
                setShowThreadsBar(false);
              }
            }}
            className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
          >
            + {isEn ? 'New Chat' : 'Yeni Sohbet'}
          </button>
          {threads.map((t) => (
            <div
              key={t.id}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border ${
                t.id === activeThreadId
                  ? 'bg-indigo-500/20 border-indigo-500/50 text-white font-semibold'
                  : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:text-white'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setActiveThreadId(t.id);
                  setShowThreadsBar(false);
                }}
                onDoubleClick={() => {
                  const next = window.prompt(isEn ? 'Rename chat:' : 'Sohbeti yeniden adlandır:', t.title);
                  if (next) renameThread(t.id, next);
                }}
                className="truncate max-w-[160px]"
                title={isEn ? 'Click to switch · Double-click to rename' : 'Geçiş yap · Yeniden adlandırmak için çift tıkla'}
              >
                {t.title}
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = window.prompt(isEn ? 'Rename chat:' : 'Sohbeti yeniden adlandır:', t.title);
                  if (next) renameThread(t.id, next);
                }}
                className="text-slate-500 hover:text-indigo-400 text-[11px]"
                title={isEn ? 'Rename thread' : 'Yeniden adlandır'}
                aria-label={`Rename ${t.title}`}
              >
                ✎
              </button>
              <button
                type="button"
                onClick={() => deleteThread(t.id)}
                className="text-slate-500 hover:text-rose-400"
                title={isEn ? 'Delete thread' : 'Sohbeti sil'}
                aria-label={`Delete ${t.title}`}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      {quotaAlert && (
        <div
          data-testid={quotaAlert.kind === 'quota' ? 'ai-quota-exceeded-banner' : 'ai-service-paused-banner'}
          className={`mb-2 px-3.5 py-2.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 shrink-0 ${
            quotaAlert.kind === 'quota'
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
              : 'bg-amber-500/15 border-amber-500/35 text-amber-200'
          }`}
        >
          <div>
            <span className="font-semibold">{quotaAlert.message}</span>
            {quotaAlert.resetAt && (
              <span className="ml-2 text-[11px] font-mono opacity-80">
                (Resets {quotaAlert.resetAt.slice(0, 10)})
              </span>
            )}
          </div>
          {quotaAlert.kind === 'quota' && (
            <Link
              href="/billing"
              className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold"
            >
              {isEn ? 'Upgrade Plan →' : 'Planı Yükselt →'}
            </Link>
          )}
        </div>
      )}

      {/* Dynamic Quick Action Chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-1 shrink-0 mb-1">
        {[
          { label: isEn ? '📊 Analyze My Portfolio' : '📊 Portföyümü Analiz Et', query: isEn ? 'Analyze my open positions and recent closed trades' : 'Açık pozisyonlarımı ve son kapanan işlemlerimi analiz et' },
          { label: isEn ? '🎯 Market Regime' : '🎯 Piyasa Rejimi', query: isEn ? 'What is the current US and BIST market regime?' : 'Güncel ABD ve BIST piyasa rejimi nedir?' },
          { label: '⚡ Screener: NVDA & MSFT', query: isEn ? 'Compare NVDA and MSFT screener scores and valuations' : 'NVDA ve MSFT tarayıcı skorlarını ve değerlemelerini karşılaştır' },
          { label: '🧠 Multi-Agent: THYAO', query: 'Multi-Agent analiz THYAO' },
        ].map((chip, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => handleQuickChipClick(chip.query)}
            className="px-2.5 py-1 rounded-xl text-[11px] font-semibold whitespace-nowrap bg-gray-100 dark:bg-gray-800/80 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-gray-700 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400 border border-gray-200 dark:border-gray-700/80 transition-all cursor-pointer shadow-2xs"
          >
            {chip.label}
          </button>
        ))}
      </div>

      {/* Main Chat Thread */}
      <div
        ref={chatScrollRef}
        style={{ WebkitOverflowScrolling: 'touch' }}
        className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain touch-pan-y px-1 sm:px-2 py-3 space-y-4"
      >
        {messages.map((msg, msgIdx) => {
          const isUser = msg.role === 'user';
          return (
            <div
              key={msg.id}
              className={`flex items-start gap-2.5 sm:gap-3 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
            >
              {/* Avatar */}
              <div
                className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center text-xs shrink-0 font-bold shadow-sm ${
                  isUser
                    ? 'bg-blue-600 text-white'
                    : 'bg-purple-100 dark:bg-purple-950/80 text-purple-700 dark:text-purple-300 border border-purple-300 dark:border-purple-800'
                }`}
              >
                {isUser ? '👤' : '🤖'}
              </div>

              {/* Message Bubble */}
              <div
                className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3 shadow-sm ${
                  isUser
                    ? 'bg-blue-600 text-white rounded-tr-none'
                    : 'bg-white dark:bg-gray-800/90 text-gray-900 dark:text-gray-100 border border-gray-200/80 dark:border-gray-700/80 rounded-tl-none'
                }`}
              >
                {/* Tool Badges on Assistant Messages */}
                {!isUser && msg.toolsExecuted && msg.toolsExecuted.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-2.5 pb-2 border-b border-gray-100 dark:border-gray-700/60">
                    {msg.toolsExecuted.map((t, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/70"
                      >
                        {getToolDisplayName(t)}
                      </span>
                    ))}
                  </div>
                )}

                {/* Content */}
                <div className="text-xs sm:text-sm">
                  {isUser ? (
                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  ) : (
                    <div className="space-y-2 leading-relaxed">
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        disallowedElements={['img']}
                        components={{
                          strong: ({ node: _n, children, ...props }) => {
                            const text = typeof children === 'string' ? children.trim() : '';
                            const cleanSym = text.replace(/\.IS$/, '');
                            const hasVerifiedMap =
                              msg.verifiedTickers !== undefined && msg.verifiedTickers !== null;
                            const verifiedTarget = hasVerifiedMap
                              ? msg.verifiedTickers?.[cleanSym] || msg.verifiedTickers?.[text]
                              : undefined;
                            const canLink = hasVerifiedMap
                              ? Boolean(onSelectTicker && verifiedTarget)
                              : Boolean(onSelectTicker && TICKER_PATTERN.test(text) && !NON_TICKER_ACRONYMS.has(cleanSym));
                            if (canLink && onSelectTicker) {
                              return (
                                <button
                                  type="button"
                                  onClick={() => onSelectTicker(verifiedTarget || cleanSym)}
                                  className="inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-300 font-bold text-xs border border-indigo-500/30 transition-colors cursor-pointer"
                                  title={`Inspect ${text}`}
                                >
                                  {text}
                                </button>
                              );
                            }
                            return <strong {...props}>{children}</strong>;
                          },
                          a: ({ node: _n, ...props }) => (
                            <a {...props} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline" />
                          ),
                          table: ({ node: _n, ...props }) => (
                            <div className="overflow-x-auto my-2">
                              <table {...props} className="w-full text-xs border-collapse border border-slate-700/70" />
                            </div>
                          ),
                          th: ({ node: _n, ...props }) => (
                            <th {...props} className="px-2 py-1 text-left font-semibold bg-slate-800/80 border border-slate-700/70" />
                          ),
                          td: ({ node: _n, ...props }) => (
                            <td {...props} className="px-2 py-1 border border-slate-700/70" />
                          ),
                          ul: ({ node: _n, ...props }) => <ul {...props} className="list-disc pl-5 space-y-0.5" />,
                          ol: ({ node: _n, ...props }) => <ol {...props} className="list-decimal pl-5 space-y-0.5" />,
                          pre: ({ node: _n, ...props }) => (
                            <pre {...props} className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 overflow-x-auto text-xs [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-slate-200" />
                          ),
                          code: ({ node: _n, ...props }) => (
                            <code {...props} className="px-1 py-0.5 rounded bg-slate-800/80 text-indigo-300 text-[11px]" />
                          ),
                        }}
                      >
                        {msg.content}
                      </ReactMarkdown>
                    </div>
                  )}
                </div>

                {/* Source Citations */}
                {!isUser && msg.sources && msg.sources.length > 0 && (
                  <div className="mt-3 pt-2 border-t border-gray-100 dark:border-gray-700/60">
                    <span className="text-[10px] font-bold text-gray-400 uppercase tracking-wider block mb-1">
                      {isEn ? 'Verified Sources & Data Feeds:' : 'Doğrulanan Kaynaklar ve Veri Akışları:'}
                    </span>
                    <div className="space-y-0.5">
                      {msg.sources.map((s, idx) => (
                        <div key={idx} className="text-[11px] text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
                          <span className="text-blue-500">🔗</span>
                          {s.url ? (
                            <a
                              href={s.url}
                              target="_blank"
                              rel="noreferrer"
                              className="hover:underline text-blue-600 dark:text-blue-400 font-medium"
                            >
                              {s.title}
                            </a>
                          ) : (
                            <span className="font-medium text-gray-700 dark:text-gray-300">{s.title}</span>
                          )}
                          <span className="text-[10px] text-gray-400">({s.source})</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Timestamp & Message Actions */}
                <div className={`flex items-center justify-between gap-2 text-[10px] mt-1.5 ${isUser ? 'text-blue-100 justify-end' : 'text-gray-400'}`}>
                  {!isUser && msg.id !== 'welcome' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopyMessage(msg.id, msg.content)}
                        className="hover:text-white transition-colors"
                        title={isEn ? 'Copy response' : 'Yanıtı kopyala'}
                      >
                        {copiedMsgId === msg.id ? (isEn ? '✓ Copied' : '✓ Kopyalandı') : (isEn ? '📋 Copy' : '📋 Kopyala')}
                      </button>
                      {msgIdx === messages.length - 1 &&
                        !isLoading &&
                        !(msg.toolsExecuted || []).some((t) => t.toLowerCase().includes('multi_agent')) && (
                          <button
                            type="button"
                            onClick={handleRegenerateLast}
                            className="hover:text-white transition-colors"
                            title={isEn ? 'Regenerate response' : 'Yeniden oluştur'}
                          >
                            ↻ {isEn ? 'Regenerate' : 'Yenile'}
                          </button>
                        )}
                    </div>
                  )}
                  <span>{msg.timestamp}</span>
                </div>
              </div>
            </div>
          );
        })}

        {/* Loading Indicator */}
        {isLoading && (
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-purple-100 dark:bg-purple-950/80 text-purple-700 dark:text-purple-300 border border-purple-300 dark:border-purple-800 flex items-center justify-center text-xs animate-pulse font-bold">
              🤖
            </div>
            <div className="bg-white dark:bg-gray-800/90 border border-gray-200 dark:border-gray-700/80 rounded-2xl rounded-tl-none px-4 py-3 shadow-sm flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-blue-500 animate-ping" />
              <span className="text-xs text-gray-600 dark:text-gray-300 font-medium">
                {isEn ? 'Querying database & analyzing news...' : 'Veritabanı taranıyor & canlı haberler analiz ediliyor...'}
              </span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Clean Unconstrained Input Bar */}
      <div
        className={
          compact
            ? 'shrink-0 bg-[#070b13]/95 pt-1.5 pb-0.5'
            : 'sticky bottom-[58px] md:static bg-white/95 dark:bg-[#070b13]/95 backdrop-blur-md pt-2 pb-1 z-20'
        }
      >
        <form onSubmit={handleSendMessage} className="relative flex items-center gap-1.5 sm:gap-2 p-1.5 sm:p-2 rounded-2xl bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-lg">
          <textarea
            ref={textareaRef}
            rows={1}
            value={inputQuery}
            onChange={(e) => setInputQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              compact
                ? isEn
                  ? 'Ask about any stock or your portfolio...'
                  : 'Hisse veya portföyünüzü sorun...'
                : isEn
                  ? 'Ask freely about any stock (e.g. TURSG, THYAO), dividends, ORB...'
                  : 'Serbestçe sorun (Örn: TURSG, THYAO, portföy, temettü...)'
            }
            className="flex-1 max-h-28 min-h-[36px] py-1.5 px-2.5 sm:px-3 rounded-xl resize-none text-xs sm:text-sm bg-transparent text-gray-900 dark:text-white placeholder-gray-400 focus:outline-none leading-5"
          />

          {isLoading ? (
            <button
              type="button"
              onClick={handleStopStreaming}
              className="px-3 py-1.5 sm:px-4 sm:py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs sm:text-sm shadow-md transition-all flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <span>{isEn ? 'Stop' : 'Durdur'}</span>
            </button>
          ) : (
            <button
              type="submit"
              disabled={!inputQuery.trim()}
              className="px-3 py-1.5 sm:px-4 sm:py-2 rounded-xl bg-gradient-to-r from-blue-600 to-purple-600 text-white font-bold text-xs sm:text-sm shadow-md shadow-blue-500/20 disabled:opacity-50 disabled:cursor-not-allowed hover:opacity-95 transition-all flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <span>{isEn ? 'Send' : 'Gönder'}</span>
              <span>🚀</span>
            </button>
          )}
        </form>
        {compact ? (
          <p className="text-[9px] text-slate-500 text-center mt-1 truncate">
            {isEn
              ? 'Educational AI decision-support only — not personalized financial advice (SEC/FCA/SPK).'
              : 'Yasal Uyarı (SPK): AI yanıtları karar destek amaçlıdır, yatırım tavsiyesi değildir.'}
          </p>
        ) : (
          <RegulatoryDisclaimer variant="compact" context="ai" className="mt-2 pt-2" />
        )}
      </div>
    </div>
  );
}
