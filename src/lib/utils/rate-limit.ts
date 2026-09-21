// Simple in-memory rate limiter for API routes

interface RateLimitEntry {
  count: number;
  resetTime: number;
}

const rateLimitMap = new Map<string, RateLimitEntry>();

export interface RateLimitConfig {
  maxRequests: number;
  windowMs: number;
}

export const RATE_LIMITS = {
  login: { maxRequests: 5, windowMs: 60 * 1000 },
  signup: { maxRequests: 3, windowMs: 60 * 1000 },
  passwordReset: { maxRequests: 2, windowMs: 10 * 60 * 1000 },
  aiChat: { maxRequests: 30, windowMs: 60 * 60 * 1000 },
  aiPlanGeneration: { maxRequests: 10, windowMs: 60 * 60 * 1000 },
  aiDailySummary: { maxRequests: 2, windowMs: 24 * 60 * 60 * 1000 },
  aiWeeklySummary: { maxRequests: 1, windowMs: 7 * 24 * 60 * 60 * 1000 },
  aiAdjustment: { maxRequests: 5, windowMs: 24 * 60 * 60 * 1000 },
  profileUpdate: { maxRequests: 30, windowMs: 60 * 60 * 1000 },
  accountExport: { maxRequests: 3, windowMs: 60 * 60 * 1000 },
  accountDelete: { maxRequests: 2, windowMs: 24 * 60 * 60 * 1000 },
  notifications: { maxRequests: 60, windowMs: 60 * 60 * 1000 },
} as const;

export function checkRateLimit(
  key: string,
  config: RateLimitConfig
): { allowed: boolean; remaining: number; resetIn: number } {
  const now = Date.now();
  const entry = rateLimitMap.get(key);

  if (!entry || now > entry.resetTime) {
    rateLimitMap.set(key, { count: 1, resetTime: now + config.windowMs });
    return { allowed: true, remaining: config.maxRequests - 1, resetIn: config.windowMs };
  }

  if (entry.count >= config.maxRequests) {
    return { allowed: false, remaining: 0, resetIn: entry.resetTime - now };
  }

  entry.count++;
  return {
    allowed: true,
    remaining: config.maxRequests - entry.count,
    resetIn: entry.resetTime - now,
  };
}
