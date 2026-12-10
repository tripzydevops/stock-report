-- Migration: Create ai_chat_threads and ai_chat_messages with strict auth.uid() RLS

CREATE TABLE IF NOT EXISTS public.ai_chat_threads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    title TEXT NOT NULL DEFAULT 'New Chat',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_chat_threads_user_updated
    ON public.ai_chat_threads (user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.ai_chat_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    thread_id UUID NOT NULL REFERENCES public.ai_chat_threads(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
    content TEXT NOT NULL,
    tools_executed JSONB DEFAULT '[]'::jsonb,
    sources JSONB DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_chat_messages_thread_created
    ON public.ai_chat_messages (thread_id, created_at ASC);

ALTER TABLE public.ai_chat_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ai_chat_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own ai_chat_threads" ON public.ai_chat_threads;
CREATE POLICY "Users manage own ai_chat_threads"
    ON public.ai_chat_threads
    FOR ALL
    TO authenticated
    USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users manage own ai_chat_messages" ON public.ai_chat_messages;
CREATE POLICY "Users manage own ai_chat_messages"
    ON public.ai_chat_messages
    FOR ALL
    TO authenticated
    USING (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.ai_chat_threads t
            WHERE t.id = ai_chat_messages.thread_id
              AND t.user_id = auth.uid()
        )
    )
    WITH CHECK (
        auth.uid() = user_id
        AND EXISTS (
            SELECT 1 FROM public.ai_chat_threads t
            WHERE t.id = ai_chat_messages.thread_id
              AND t.user_id = auth.uid()
        )
    );
