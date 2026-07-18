import { createOperationalEvent } from '../observability/events.mjs';

function pseudonym(pseudonymizer, accountId) {
  if (!pseudonymizer?.forAccount) throw new TypeError('an account pseudonymizer is required');
  return pseudonymizer.forAccount(accountId);
}

export function quotaObservationEvent(row, { sequence, pseudonymizer }) {
  return createOperationalEvent({
    eventType: 'accounting.quota.observed', producer: 'M07', sourceObservationId: row.id,
    sequence, observedAt: row.observed_at, conversationId: row.conversation_id,
    accountPseudonym: pseudonym(pseudonymizer, row.account_id),
    data: {
      sourceObservationId: row.source_observation_id, metric: row.metric, value: row.numeric_value,
      unit: row.unit, source: row.source, quality: row.quality, freshness: row.freshness_state,
      scope: row.scope, modelId: row.model_id, capacityClass: row.capacity_class,
      freshUntil: row.fresh_until, resetAt: row.reset_at,
    },
  });
}

export function usageObservationEvent(row, { sequence, pseudonymizer }) {
  return createOperationalEvent({
    eventType: 'accounting.usage.observed', producer: 'M07', sourceObservationId: row.id,
    sequence, observedAt: row.observed_at, requestId: row.request_id, attemptId: row.attempt_id,
    conversationId: row.conversation_id, accountPseudonym: pseudonym(pseudonymizer, row.account_id),
    data: {
      sourceObservationId: row.source_observation_id, category: row.category, value: row.token_count,
      unit: 'tokens', source: row.source, quality: row.quality, freshness: row.freshness_state,
      modelId: row.model_id,
    },
  });
}
