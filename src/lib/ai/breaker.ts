import type { AIProvider } from './registry';

/**
 * Per-provider circuit breaker. After a run of consecutive failures the
 * provider is moved to the back of the chain for a cool-down, so a provider
 * that is down costs one failed request, not a timeout on every request.
 *
 * In-memory, so it is per server instance — exactly the scope that matters:
 * a warm instance stops paying for an outage it has already seen.
 */

const FAILURES_TO_OPEN = 3;
const OPEN_FOR_MS = 60_000;

interface CircuitState {
  failures: number;
  openUntil: number;
}

const circuits = new Map<AIProvider, CircuitState>();

function state(provider: AIProvider): CircuitState {
  let current = circuits.get(provider);
  if (!current) {
    current = { failures: 0, openUntil: 0 };
    circuits.set(provider, current);
  }
  return current;
}

export function isCircuitOpen(provider: AIProvider, now = Date.now()) {
  return state(provider).openUntil > now;
}

export function recordSuccess(provider: AIProvider) {
  const current = state(provider);
  current.failures = 0;
  current.openUntil = 0;
}

export function recordFailure(provider: AIProvider, now = Date.now()) {
  const current = state(provider);
  current.failures += 1;
  if (current.failures >= FAILURES_TO_OPEN) {
    current.openUntil = now + OPEN_FOR_MS;
    current.failures = 0;
  }
}

/** Test hook. */
export function resetCircuits() {
  circuits.clear();
}
