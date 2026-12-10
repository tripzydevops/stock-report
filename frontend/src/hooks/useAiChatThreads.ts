'use client';

import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabaseClient';

export interface ChatThread {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface PersistedChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  toolsExecuted?: string[];
  sources?: { title: string; source: string; url?: string; published?: string }[];
}

function autoTitle(firstPrompt: string): string {
  const cleaned = firstPrompt.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'New Chat';
  return cleaned.length > 52 ? `${cleaned.slice(0, 52)}…` : cleaned;
}

export function useAiChatThreads(userId: string | null) {
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [loadingThreads, setLoadingThreads] = useState<boolean>(false);

  const loadThreads = useCallback(async () => {
    if (!userId) {
      setThreads([]);
      setActiveThreadId(null);
      return;
    }
    setLoadingThreads(true);
    try {
      const { data, error } = await supabase
        .from('ai_chat_threads')
        .select('id, title, created_at, updated_at')
        .order('updated_at', { ascending: false })
        .limit(50);

      if (error) throw error;
      const list = (data || []) as ChatThread[];
      setThreads(list);
      if (list.length > 0 && !activeThreadId) {
        setActiveThreadId(list[0].id);
      }
    } catch (err) {
      console.warn('Failed to load AI chat threads:', err);
    } finally {
      setLoadingThreads(false);
    }
  }, [userId, activeThreadId]);

  useEffect(() => {
    loadThreads();
  }, [loadThreads]);

  const loadThreadMessages = useCallback(
    async (threadId: string): Promise<PersistedChatMessage[]> => {
      if (!userId) return [];
      const { data, error } = await supabase
        .from('ai_chat_messages')
        .select('id, role, content, tools_executed, sources, created_at')
        .eq('thread_id', threadId)
        .order('created_at', { ascending: true });

      if (error || !data) return [];
      return data.map((m: any) => ({
        id: String(m.id),
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: String(m.content || ''),
        timestamp: new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        toolsExecuted: Array.isArray(m.tools_executed) ? m.tools_executed : [],
        sources: Array.isArray(m.sources) ? m.sources : [],
      }));
    },
    [userId]
  );

  const createThread = useCallback(
    async (initialTitle = 'New Chat'): Promise<ChatThread | null> => {
      if (!userId) return null;
      const { data, error } = await supabase
        .from('ai_chat_threads')
        .insert({ user_id: userId, title: autoTitle(initialTitle) })
        .select('id, title, created_at, updated_at')
        .single();

      if (error || !data) return null;
      const created = data as ChatThread;
      setThreads((prev) => [created, ...prev]);
      setActiveThreadId(created.id);
      return created;
    },
    [userId]
  );

  const renameThread = useCallback(
    async (threadId: string, newTitle: string) => {
      if (!userId || !newTitle.trim()) return;
      const clean = newTitle.trim().slice(0, 80);
      setThreads((prev) => prev.map((t) => (t.id === threadId ? { ...t, title: clean } : t)));
      await supabase
        .from('ai_chat_threads')
        .update({ title: clean, updated_at: new Date().toISOString() })
        .eq('id', threadId);
    },
    [userId]
  );

  const deleteThread = useCallback(
    async (threadId: string) => {
      if (!userId) return;
      setThreads((prev) => {
        const next = prev.filter((t) => t.id !== threadId);
        if (activeThreadId === threadId) {
          setActiveThreadId(next.length > 0 ? next[0].id : null);
        }
        return next;
      });
      await supabase.from('ai_chat_threads').delete().eq('id', threadId);
    },
    [userId, activeThreadId]
  );

  const deleteMessage = useCallback(
    async (messageId: string) => {
      if (!userId || !messageId) return;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(messageId)) return;
      const { error } = await supabase.from('ai_chat_messages').delete().eq('id', messageId);
      if (error) {
        console.warn('Failed to delete previous AI message:', error.message);
      }
    },
    [userId]
  );

  const persistMessage = useCallback(
    async (
      threadId: string,
      role: 'user' | 'assistant',
      content: string,
      toolsExecuted: string[] = [],
      sources: PersistedChatMessage['sources'] = []
    ): Promise<string | null> => {
      if (!userId || !threadId || !content.trim()) return null;
      const now = new Date().toISOString();
      const { data, error } = await supabase
        .from('ai_chat_messages')
        .insert({
          thread_id: threadId,
          user_id: userId,
          role,
          content,
          tools_executed: toolsExecuted,
          sources,
        })
        .select('id')
        .single();
      if (error || !data?.id) return null;
      await supabase
        .from('ai_chat_threads')
        .update({ updated_at: now })
        .eq('id', threadId);
      return String(data.id);
    },
    [userId]
  );

  const importLegacyLocalStorageOnce = useCallback(
    async (legacyMessages: PersistedChatMessage[]) => {
      if (!userId || typeof window === 'undefined') return null;
      const flagKey = `marketpulse_ai_imported_v1_${userId}`;
      if (localStorage.getItem(flagKey) === '1') return null;
      if (!legacyMessages || legacyMessages.length === 0) {
        localStorage.setItem(flagKey, '1');
        return null;
      }

      // Only import if user has zero threads in Supabase (idempotent across devices/logins)
      const { count } = await supabase
        .from('ai_chat_threads')
        .select('id', { count: 'exact', head: true });

      if ((count ?? 0) > 0) {
        localStorage.setItem(flagKey, '1');
        return null;
      }

      const firstUserMsg = legacyMessages.find((m) => m.role === 'user')?.content || 'Imported Chat';
      const thread = await createThread(firstUserMsg);
      if (!thread) return null;

      const rows = legacyMessages.map((m) => ({
        thread_id: thread.id,
        user_id: userId,
        role: m.role,
        content: m.content,
        tools_executed: m.toolsExecuted || [],
        sources: m.sources || [],
      }));
      await supabase.from('ai_chat_messages').insert(rows);
      localStorage.setItem(flagKey, '1');
      return thread;
    },
    [userId, createThread]
  );

  return {
    threads,
    activeThreadId,
    setActiveThreadId,
    loadingThreads,
    loadThreadMessages,
    createThread,
    renameThread,
    deleteThread,
    deleteMessage,
    persistMessage,
    importLegacyLocalStorageOnce,
  };
}
