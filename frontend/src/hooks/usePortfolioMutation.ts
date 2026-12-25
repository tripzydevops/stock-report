'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  PortfolioActionStatus,
  PortfolioMutation,
  PortfolioMutationRequest,
  PortfolioMutationResult,
} from '../types/portfolioMutation';
import {
  getOfflineMutationQueue,
  getFailedMutationList,
} from '../lib/portfolioMutationStorage';
import {
  createPortfolioMutationController,
  resolveEndpointForMutation as coreResolveEndpoint,
} from '../lib/portfolioMutationCore';
import { supabase } from '../lib/supabaseClient';

export interface UsePortfolioMutationOptions {
  onReconciliationSuccess?: (result: unknown, mutation: PortfolioMutation) => void;
  getAuthToken?: () => Promise<string | null>;
  refreshAuthSession?: () => Promise<boolean>;
  isOffline?: boolean;
}

export interface UsePortfolioMutationReturn {
  status: PortfolioActionStatus;
  activeAction: PortfolioMutation | null;
  failedActions: PortfolioMutation[];
  offlineQueueCount: number;
  executeMutation: (request: PortfolioMutationRequest) => Promise<PortfolioMutationResult>;
  retryAction: (clientOrderId: string) => Promise<void>;
  discardAction: (clientOrderId: string) => Promise<void>;
  discardAllFailedActions: () => Promise<void>;
  drainQueue: () => Promise<void>;
}

/**
 * Resolves endpoint and HTTP method based on mutation type.
 * Re-exported from the core so there is exactly one implementation.
 */
export function resolveEndpointForMutation(mutation: PortfolioMutation): { url: string; method: string } {
  return coreResolveEndpoint(mutation);
}

type ServerResponse = { ok: boolean; status: number; data?: any; error?: string; retryAfterMs?: number };

/**
 * React adapter around createPortfolioMutationController().
 * Owns React state, refs, effects and the fetch transport only; every state
 * transition and storage mutation is delegated to the core.
 */
export function usePortfolioMutation(
  options: UsePortfolioMutationOptions = {}
): UsePortfolioMutationReturn {
  const [status, setStatus] = useState<PortfolioActionStatus>('IDLE');
  const [activeAction, setActiveAction] = useState<PortfolioMutation | null>(null);
  const [failedActions, setFailedActions] = useState<PortfolioMutation[]>(() => getFailedMutationList());
  const [offlineQueueCount, setOfflineQueueCount] = useState<number>(() => getOfflineMutationQueue().length);

  // Always-current option values, so the long-lived controller never closes over stale ones
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const syncStateFromStorage = useCallback(() => {
    setFailedActions(getFailedMutationList());
    setOfflineQueueCount(getOfflineMutationQueue().length);
  }, []);

  /** fetch transport: routes each mutation to its endpoint, honours Idempotency-Key & Retry-After */
  const sendRequestToServer = useCallback(async (mutation: PortfolioMutation): Promise<ServerResponse> => {
    let token: string | null = null;
    const getAuthToken = optionsRef.current.getAuthToken;
    if (getAuthToken) {
      try {
        token = await getAuthToken();
      } catch {}
    }

    const { url, method } = resolveEndpointForMutation(mutation);

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Idempotency-Key': mutation.clientOrderId,
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    try {
      const bodyPayload = method === 'DELETE' ? undefined : JSON.stringify({
        ...mutation.body,
        client_order_id: mutation.clientOrderId,
        type: mutation.type === 'DEPOSIT' || mutation.type === 'WITHDRAW' ? mutation.type : undefined,
        transferType: mutation.type === 'DEPOSIT' || mutation.type === 'WITHDRAW' ? (mutation.type === 'WITHDRAW' ? 'WITHDRAWAL' : 'DEPOSIT') : undefined,
      });

      const res = await fetch(url, { method, headers, body: bodyPayload });

      let retryAfterMs: number | undefined;
      const retryAfterHeader = res.headers.get('Retry-After');
      if (retryAfterHeader) {
        const parsedSec = parseInt(retryAfterHeader, 10);
        if (Number.isFinite(parsedSec) && parsedSec > 0) {
          retryAfterMs = parsedSec * 1000;
        }
      }

      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        return { ok: true, status: res.status, data: json };
      }
      return { ok: false, status: res.status, error: json.error || `HTTP ${res.status}`, retryAfterMs };
    } catch (networkErr: any) {
      return {
        ok: false,
        status: 0,
        error: networkErr?.message || 'Network unreachable or connection timed out',
      };
    }
  }, []);

  // One controller for the lifetime of the component; live values come through refs/getters
  const controllerRef = useRef<ReturnType<typeof createPortfolioMutationController> | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = createPortfolioMutationController({
      sendRequestToServer: (m: PortfolioMutation) => sendRequestToServer(m),
      onReconciliationSuccess: (data: unknown, mutation: PortfolioMutation) =>
        optionsRef.current.onReconciliationSuccess?.(data, mutation),
      refreshAuthSession: async () => {
        if (optionsRef.current.refreshAuthSession) {
          return optionsRef.current.refreshAuthSession();
        }
        try {
          const { data, error } = await supabase.auth.refreshSession();
          return Boolean(!error && data?.session?.access_token);
        } catch {
          return false;
        }
      },
      isOffline: () =>
        Boolean(optionsRef.current.isOffline) ||
        (typeof navigator !== 'undefined' && !navigator.onLine),
    });
  }
  const controller = controllerRef.current;

  // Mirror controller state into React state
  useEffect(() => {
    const unsubscribe = controller.subscribe(({ status: s, activeAction: a }: { status: PortfolioActionStatus; activeAction: PortfolioMutation | null }) => {
      setStatus(s);
      setActiveAction(a);
      syncStateFromStorage();
    });
    syncStateFromStorage();

    // Cross-tab changes (and the same-tab events dispatched by the storage module)
    const handleStorage = (e: StorageEvent) => {
      if (
        e.key?.includes('portfolio.mutations') ||
        e.key?.includes('marketpulse_offline') ||
        e.key?.includes('marketpulse_failed')
      ) {
        syncStateFromStorage();
      }
    };
    // Refresh session before replaying queued mutations when returning from background
    const handleVisibility = async () => {
      if (typeof document === 'undefined' || document.visibilityState !== 'visible') return;
      if (getOfflineMutationQueue().length === 0) return;
      try {
        if (optionsRef.current.refreshAuthSession) {
          await optionsRef.current.refreshAuthSession();
        } else {
          await supabase.auth.refreshSession();
        }
      } catch {
        // Non-blocking: drainQueue will keep items queued if still unauthenticated
      }
      await controller.drainQueue();
    };
    window.addEventListener('storage', handleStorage);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      unsubscribe();
      window.removeEventListener('storage', handleStorage);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [controller, syncStateFromStorage]);

  // Stable function identities so consumers' effects don't re-fire spuriously
  const executeMutation = useCallback(
    (request: PortfolioMutationRequest): Promise<PortfolioMutationResult> => controller.executeMutation(request),
    [controller]
  );
  const retryAction = useCallback((id: string) => controller.retryAction(id), [controller]);
  const discardAction = useCallback((id: string) => controller.discardAction(id), [controller]);
  const discardAllFailedActions = useCallback(() => controller.discardAllFailedActions(), [controller]);
  const drainQueue = useCallback(() => controller.drainQueue(), [controller]);

  return {
    status,
    activeAction,
    failedActions,
    offlineQueueCount,
    executeMutation,
    retryAction,
    discardAction,
    discardAllFailedActions,
    drainQueue,
  };
}
