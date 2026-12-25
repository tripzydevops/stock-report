import {
  createPortfolioMutationController as createController,
  resolveEndpointForMutation as resolveEndpoint,
  shouldRollbackOnDeterministicFailure,
} from './portfolioMutationCore.mjs';
import type {
  PortfolioActionStatus,
  PortfolioMutation,
  PortfolioMutationRequest,
  PortfolioMutationResult,
} from '../types/portfolioMutation';

export interface MutationServerResponse {
  ok: boolean;
  status: number;
  data?: any;
  error?: string;
  retryAfterMs?: number;
}

export interface PortfolioMutationControllerOptions {
  sendRequestToServer: (mutation: PortfolioMutation) => Promise<MutationServerResponse>;
  onReconciliationSuccess?: (data: unknown, mutation: PortfolioMutation) => void;
  refreshAuthSession?: () => Promise<boolean>;
  isOffline?: boolean | (() => boolean);
  rollbackRegistry?: Map<string, () => void>;
}

export interface PortfolioMutationControllerState {
  status: PortfolioActionStatus;
  activeAction: PortfolioMutation | null;
}

export interface PortfolioMutationController {
  getStatus: () => PortfolioActionStatus;
  getActiveAction: () => PortfolioMutation | null;
  subscribe: (listener: (state: PortfolioMutationControllerState) => void) => () => void;
  executeMutation: (request: PortfolioMutationRequest) => Promise<PortfolioMutationResult>;
  retryAction: (clientOrderId: string) => Promise<void>;
  discardAction: (clientOrderId: string) => Promise<void>;
  discardAllFailedActions: () => Promise<void>;
  drainQueue: () => Promise<void>;
}

/** Typed facade over the single JS implementation in portfolioMutationCore.mjs */
export const createPortfolioMutationController = createController as (
  options: PortfolioMutationControllerOptions
) => PortfolioMutationController;

export const resolveEndpointForMutation = resolveEndpoint as (
  mutation: Pick<PortfolioMutation, 'type' | 'body'>
) => { url: string; method: string };

export { shouldRollbackOnDeterministicFailure };
