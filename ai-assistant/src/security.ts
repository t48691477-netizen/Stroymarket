import type { NextFunction, Request, Response } from 'express';
import type { ChatTurn } from './types.ts';

const ipBuckets = new Map<string, number[]>();

export function sanitizePlainText(input: unknown, maxLength = 1000): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function sanitizeHistory(rawHistory: unknown): ChatTurn[] {
  if (!Array.isArray(rawHistory)) return [];
  const cleaned: ChatTurn[] = [];
  for (const item of rawHistory.slice(-12)) {
    if (!item || typeof item !== 'object') continue;
    const role = (item as Record<string, unknown>).role;
    const content = sanitizePlainText((item as Record<string, unknown>).content, 1200);
    if ((role === 'user' || role === 'assistant') && content.length > 0) {
      cleaned.push({ role, content });
    }
  }
  return cleaned;
}

export function getAllowedOrigins(): string[] {
  const raw = (process.env.ALLOWED_ORIGINS || process.env.ASSISTANT_ALLOWED_ORIGINS || '').trim();
  if (!raw) {
    return ['https://swift-horizon-fe48.htmlkin.ru'];
  }
  return raw
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function assistantCorsMiddleware(req: Request, res: Response, next: NextFunction): void {
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.replace(/\/+$/, '') : '';
  const allowed = getAllowedOrigins();

  res.setHeader('Vary', 'Origin');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  if (originHeader) {
    const requestHost = req.get('host');
    const isSameOrigin =
      Boolean(requestHost) &&
      (originHeader === `https://${requestHost}` || originHeader === `http://${requestHost}`);
    const isWildcard = allowed.includes('*');
    const isExplicitlyAllowed = allowed.includes(originHeader);

    if (isSameOrigin || isWildcard || isExplicitlyAllowed) {
      res.setHeader('Access-Control-Allow-Origin', originHeader);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Max-Age', '600');
    } else if (allowed.length > 0 && req.method !== 'GET') {
      res.status(403).json({ error: 'Источник запроса не разрешён политикой CORS.' });
      return;
    }
  }

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  next();
}

export function createAssistantRateLimiter(maxRequestsPerMinute = 25) {
  setInterval(() => {
    const cutoff = Date.now() - 60_000;
    for (const [ip, timestamps] of ipBuckets.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        ipBuckets.delete(ip);
      } else {
        ipBuckets.set(ip, fresh);
      }
    }
  }, 60_000).unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    const clientIp = (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);

    const now = Date.now();
    const recent = (ipBuckets.get(clientIp) || []).filter((ts) => now - ts < 60_000);
    if (recent.length >= maxRequestsPerMinute) {
      res.status(429).json({
        error: 'Слишком много запросов к ИИ-консультанту. Подождите минуту и повторите.',
      });
      return;
    }
    recent.push(now);
    ipBuckets.set(clientIp, recent);
    next();
  };
}

export function sanitizeSafeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : 'Внутренняя ошибка сервера.';
  // Scrub potential API key patterns if any upstream error echoed a key fragment
  return raw.replace(/sk-[a-zA-Z0-9_-]{8,}/g, 'sk-***').slice(0, 220);
}
