import dotenv from 'dotenv';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import path from 'node:path';
import {
  BookingConflictError,
  ForbiddenError,
  HoldExpiredError,
  NotFoundError,
  ValidationError,
  createSeatMapDatabase,
  type SeatMapDbOptions,
} from './server/db.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

export interface AppServerOptions extends SeatMapDbOptions {
  rateLimitMaxRequests?: number;
  rateLimitWindowMs?: number;
  allowedOrigins?: string[];
}

function parseStringArray(value: unknown, fieldName: string): string[] {
  if (!Array.isArray(value)) {
    throw new ValidationError(`${fieldName} must be an array of strings.`);
  }
  return value.map((item) => {
    if (typeof item !== 'string') {
      throw new ValidationError(`${fieldName} must contain only string identifiers.`);
    }
    return item.trim();
  });
}

function extractCallerSessionId(req: Request): string {
  const fromHeader = req.get('x-session-id');
  if (typeof fromHeader === 'string' && fromHeader.trim()) {
    return fromHeader.trim();
  }
  const fromQuery = req.query.sessionId;
  if (typeof fromQuery === 'string' && fromQuery.trim()) {
    return fromQuery.trim();
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  if (typeof body.sessionId === 'string' && body.sessionId.trim()) {
    return body.sessionId.trim();
  }
  return '';
}

function createRateLimiter(maxRequests: number, windowMs: number, nowFn: () => number) {
  const buckets = new Map<string, number[]>();

  return (req: Request, res: Response, next: NextFunction) => {
    const key =
      extractCallerSessionId(req) ||
      req.ip ||
      req.socket.remoteAddress ||
      'anonymous';
    const now = nowFn();
    const cutoff = now - windowMs;

    const existing = (buckets.get(key) ?? []).filter((ts) => ts > cutoff);
    if (existing.length >= maxRequests) {
      const oldest = existing[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Too many booking requests. Please wait a moment and try again.',
        code: 'RATE_LIMITED',
      });
      return;
    }

    existing.push(now);
    buckets.set(key, existing);

    // Opportunistic cleanup so memory never grows unbounded
    if (buckets.size > 5000) {
      for (const [k, stamps] of buckets.entries()) {
        if (stamps.every((s) => s <= cutoff)) buckets.delete(k);
      }
    }

    next();
  };
}

export function createApp(dbPath?: string, options?: AppServerOptions) {
  const app = express();
  const db = createSeatMapDatabase(dbPath, options);
  const nowFn = options?.now ?? (() => Date.now());

  const allowedOrigins =
    options?.allowedOrigins ??
    (process.env.ALLOWED_ORIGIN || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  // Security headers (preserving iframe preview compatibility)
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=()',
    );

    const origin = req.get('origin');
    if (origin && allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader(
        'Access-Control-Allow-Methods',
        'GET, POST, DELETE, OPTIONS',
      );
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, X-Session-Id, Idempotency-Key',
      );
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  const bookingMutationLimiter = createRateLimiter(
    options?.rateLimitMaxRequests ?? 90,
    options?.rateLimitWindowMs ?? 60_000,
    nowFn,
  );

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      database: 'sqlite',
      holdDurationMs: db.holdDurationMs,
    });
  });

  app.get('/api/venues', (_req: Request, res: Response) => {
    try {
      res.json({ venues: db.listVenues() });
    } catch {
      res.status(500).json({
        error: 'Unable to load venues.',
        code: 'INTERNAL_ERROR',
      });
    }
  });

  app.get('/api/shows', (req: Request, res: Response) => {
    try {
      const bookingType =
        typeof req.query.bookingType === 'string' && req.query.bookingType.trim()
          ? req.query.bookingType.trim()
          : undefined;
      const venueId =
        typeof req.query.venueId === 'string' && req.query.venueId.trim()
          ? req.query.venueId.trim()
          : undefined;

      if (
        bookingType &&
        bookingType !== 'cinema' &&
        bookingType !== 'theatre' &&
        bookingType !== 'event'
      ) {
        res.status(400).json({
          error: 'bookingType must be cinema, theatre, or event.',
          code: 'VALIDATION_ERROR',
        });
        return;
      }

      res.json({ shows: db.listShows({ bookingType, venueId }) });
    } catch {
      res.status(500).json({
        error: 'Unable to load shows.',
        code: 'INTERNAL_ERROR',
      });
    }
  });

  app.get('/api/catalog', (_req: Request, res: Response) => {
    try {
      res.json({
        venues: db.listVenues(),
        shows: db.listShows(),
        holdDurationMs: db.holdDurationMs,
      });
    } catch {
      res.status(500).json({
        error: 'Unable to load catalog.',
        code: 'INTERNAL_ERROR',
      });
    }
  });

  app.get(
    '/api/showtimes/:eventId/:showtimeId/seats',
    (req: Request, res: Response) => {
      try {
        const eventId = String(req.params.eventId || '').trim();
        const showtimeId = String(req.params.showtimeId || '').trim();
        const sessionId =
          extractCallerSessionId(req) || 'guest_session';

        const snapshot = db.getShowtimeInventory(eventId, showtimeId, sessionId);
        res.json({
          eventId,
          showtimeId,
          holdDurationMs: db.holdDurationMs,
          serverTimeMs: snapshot.serverTimeMs,
          sessionHoldExpiresAt: snapshot.sessionHoldExpiresAt,
          counts: snapshot.counts,
          seats: snapshot.seats,
        });
      } catch (err) {
        handleRouteError(res, err, 'Unable to load seat inventory.');
      }
    },
  );

  app.post('/api/holds', bookingMutationLimiter, (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const eventId = typeof body.eventId === 'string' ? body.eventId.trim() : '';
    const showtimeId =
      typeof body.showtimeId === 'string' ? body.showtimeId.trim() : '';
    const sessionId =
      typeof body.sessionId === 'string'
        ? body.sessionId.trim()
        : extractCallerSessionId(req);

    try {
      const seatIds = parseStringArray(body.seatIds, 'seatIds');
      const result = db.holdSeats({
        eventId,
        showtimeId,
        sessionId,
        seatIds,
      });
      res.json({
        expiresAt: result.expiresAt,
        holdDurationMs: result.holdDurationMs,
        serverTimeMs: result.serverTimeMs,
        seats: result.seats,
      });
    } catch (err) {
      if (err instanceof BookingConflictError) {
        try {
          const fresh = db.getShowtimeInventory(eventId, showtimeId, sessionId);
          res.status(409).json({
            error: err.message,
            code: err.code,
            conflictingSeatIds: err.conflictingSeatIds,
            seats: fresh.seats,
            sessionHoldExpiresAt: fresh.sessionHoldExpiresAt,
            serverTimeMs: fresh.serverTimeMs,
          });
        } catch {
          res.status(409).json({
            error: err.message,
            code: err.code,
            conflictingSeatIds: err.conflictingSeatIds,
          });
        }
        return;
      }
      handleRouteError(res, err, 'Unable to reserve temporary seat hold.');
    }
  });

  app.delete('/api/holds', bookingMutationLimiter, (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const eventId = typeof body.eventId === 'string' ? body.eventId.trim() : '';
    const showtimeId =
      typeof body.showtimeId === 'string' ? body.showtimeId.trim() : '';
    const sessionId =
      typeof body.sessionId === 'string'
        ? body.sessionId.trim()
        : extractCallerSessionId(req);

    try {
      const seatIds =
        body.seatIds !== undefined
          ? parseStringArray(body.seatIds, 'seatIds')
          : undefined;
      const result = db.releaseHolds({ eventId, showtimeId, sessionId, seatIds });
      res.json({
        seats: result.seats,
        serverTimeMs: result.serverTimeMs,
      });
    } catch (err) {
      handleRouteError(res, err, 'Unable to release seat holds.');
    }
  });

  app.post('/api/bookings', bookingMutationLimiter, (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const eventId = typeof body.eventId === 'string' ? body.eventId.trim() : '';
    const showtimeId =
      typeof body.showtimeId === 'string' ? body.showtimeId.trim() : '';
    const sessionId =
      typeof body.sessionId === 'string'
        ? body.sessionId.trim()
        : extractCallerSessionId(req);

    try {
      const seatIds = parseStringArray(body.seatIds, 'seatIds');
      const deliveryMethod =
        body.deliveryMethod === undefined
          ? 'mobile_qr'
          : body.deliveryMethod === 'will_call' || body.deliveryMethod === 'mobile_qr'
            ? body.deliveryMethod
            : (() => {
                throw new ValidationError(
                  'deliveryMethod must be mobile_qr or will_call.',
                );
              })();

      const idempotencyKey =
        req.get('idempotency-key') ||
        (typeof body.idempotencyKey === 'string' ? body.idempotencyKey : undefined);

      const result = db.confirmBooking({
        eventId,
        showtimeId,
        sessionId,
        seatIds,
        attendeeName:
          typeof body.attendeeName === 'string' ? body.attendeeName : '',
        attendeeEmail:
          typeof body.attendeeEmail === 'string' ? body.attendeeEmail : '',
        attendeePhone:
          typeof body.attendeePhone === 'string' ? body.attendeePhone : '',
        deliveryMethod,
        paymentSummary:
          typeof body.paymentSummary === 'string' ? body.paymentSummary : '',
        idempotencyKey,
      });

      res.status(result.replayed ? 200 : 201).json({
        booking: result.booking,
        seats: result.seats,
        replayed: Boolean(result.replayed),
      });
    } catch (err) {
      if (err instanceof BookingConflictError || err instanceof HoldExpiredError) {
        const status = err instanceof HoldExpiredError ? 410 : 409;
        try {
          const fresh = db.getShowtimeInventory(eventId, showtimeId, sessionId);
          res.status(status).json({
            error: err.message,
            code: err.code,
            conflictingSeatIds: err.conflictingSeatIds,
            seats: fresh.seats,
            sessionHoldExpiresAt: fresh.sessionHoldExpiresAt,
            serverTimeMs: fresh.serverTimeMs,
          });
        } catch {
          res.status(status).json({
            error: err.message,
            code: err.code,
            conflictingSeatIds: err.conflictingSeatIds,
          });
        }
        return;
      }
      handleRouteError(res, err, 'Unable to confirm booking.');
    }
  });

  app.get('/api/bookings', (req: Request, res: Response) => {
    try {
      const sessionId = extractCallerSessionId(req);
      const email =
        typeof req.query.email === 'string' ? req.query.email : undefined;
      const bookings = db.listBookings({ sessionId, email });
      res.json({ bookings });
    } catch (err) {
      handleRouteError(res, err, 'Unable to load bookings.');
    }
  });

  app.get('/api/bookings/:bookingRef', (req: Request, res: Response) => {
    try {
      const bookingRef = String(req.params.bookingRef || '').trim();
      const sessionId = extractCallerSessionId(req);
      const booking = db.getBookingByRef(bookingRef, sessionId);
      res.json({ booking });
    } catch (err) {
      handleRouteError(res, err, 'Unable to load booking details.');
    }
  });

  app.post(
    '/api/bookings/:bookingRef/cancel',
    bookingMutationLimiter,
    (req: Request, res: Response) => {
      try {
        const bookingRef = String(req.params.bookingRef || '').trim();
        const sessionId = extractCallerSessionId(req);
        const result = db.cancelBooking(bookingRef, sessionId);
        res.json({ booking: result.booking });
      } catch (err) {
        if (err instanceof BookingConflictError) {
          res.status(409).json({
            error: err.message,
            code: err.code,
          });
          return;
        }
        handleRouteError(res, err, 'Unable to cancel booking.');
      }
    },
  );

  // Catch invalid JSON payloads and unhandled API errors cleanly without leaking stack traces
  app.use(
    (
      err: unknown,
      req: Request,
      res: Response,
      next: NextFunction,
    ) => {
      if (!req.path.startsWith('/api/')) {
        next(err);
        return;
      }
      if (
        err instanceof SyntaxError &&
        'status' in err &&
        (err as { status?: number }).status === 400
      ) {
        res.status(400).json({
          error: 'Malformed JSON request body.',
          code: 'VALIDATION_ERROR',
        });
        return;
      }
      res.status(500).json({
        error: 'An unexpected server error occurred.',
        code: 'INTERNAL_ERROR',
      });
    },
  );

  app.use('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({
      error: 'API endpoint not found.',
      code: 'NOT_FOUND',
    });
  });

  return { app, db };
}

function handleRouteError(res: Response, err: unknown, fallbackMessage: string) {
  if (err instanceof NotFoundError) {
    res.status(404).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof ForbiddenError) {
    res.status(403).json({ error: err.message, code: err.code });
    return;
  }
  if (err instanceof ValidationError) {
    res.status(400).json({ error: err.message, code: err.code });
    return;
  }
  res.status(500).json({ error: fallbackMessage, code: 'INTERNAL_ERROR' });
}

async function startServer() {
  const { app } = createApp();

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SeatMap server listening on http://0.0.0.0:${PORT}`);
  });
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename);

if (isDirectRun) {
  startServer();
}
