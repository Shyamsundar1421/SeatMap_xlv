import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SHOW_CATALOG, computeOrderTotals } from '../src/data/catalog.ts';
import type {
  ApiErrorCode,
  BookedSeatSnapshot,
  BookingRecord,
  BookingType,
  DeliveryMethod,
  SeatCategory,
  SeatDefinition,
  SeatWithStatus,
  ShowtimeOption,
  VenueShow,
  VenueSummary,
} from '../src/types/seatmap.ts';

export const HOLD_DURATION_MS = 5 * 60 * 1000;

export class BookingConflictError extends Error {
  code: ApiErrorCode;
  conflictingSeatIds: string[];
  constructor(
    message: string,
    conflictingSeatIds: string[],
    code: ApiErrorCode = 'SEAT_UNAVAILABLE',
  ) {
    super(message);
    this.name = 'BookingConflictError';
    this.code = code;
    this.conflictingSeatIds = conflictingSeatIds;
  }
}

export class HoldExpiredError extends Error {
  code: ApiErrorCode;
  conflictingSeatIds: string[];
  constructor(
    message: string,
    conflictingSeatIds: string[] = [],
    code: ApiErrorCode = 'HOLD_EXPIRED',
  ) {
    super(message);
    this.name = 'HoldExpiredError';
    this.code = code;
    this.conflictingSeatIds = conflictingSeatIds;
  }
}

export class ValidationError extends Error {
  code: ApiErrorCode = 'VALIDATION_ERROR';
  constructor(message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export class NotFoundError extends Error {
  code: ApiErrorCode = 'NOT_FOUND';
  constructor(message: string) {
    super(message);
    this.name = 'NotFoundError';
  }
}

export class ForbiddenError extends Error {
  code: ApiErrorCode = 'FORBIDDEN';
  constructor(message: string) {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export interface SeatMapDbOptions {
  holdDurationMs?: number;
  now?: () => number;
}

export interface SeatMapDatabase {
  db: DatabaseSync;
  holdDurationMs: number;
  listVenues: () => VenueSummary[];
  listShows: (filters?: { bookingType?: string; venueId?: string }) => VenueShow[];
  getShowtimeInventory: (
    eventId: string,
    showtimeCode: string,
    sessionId: string,
  ) => {
    show: VenueShow;
    seats: SeatWithStatus[];
    sessionHoldExpiresAt: number | null;
    serverTimeMs: number;
    counts: {
      available: number;
      selected: number;
      held: number;
      booked: number;
      blocked: number;
    };
  };
  holdSeats: (params: {
    eventId: string;
    showtimeId: string;
    sessionId: string;
    seatIds: string[];
  }) => {
    expiresAt: number | null;
    holdDurationMs: number;
    serverTimeMs: number;
    seats: SeatWithStatus[];
  };
  releaseHolds: (params: {
    eventId: string;
    showtimeId: string;
    sessionId: string;
    seatIds?: string[];
  }) => { seats: SeatWithStatus[]; serverTimeMs: number };
  confirmBooking: (params: {
    eventId: string;
    showtimeId: string;
    sessionId: string;
    seatIds: string[];
    attendeeName: string;
    attendeeEmail: string;
    attendeePhone: string;
    deliveryMethod: DeliveryMethod;
    paymentSummary: string;
    idempotencyKey?: string;
  }) => { booking: BookingRecord; seats: SeatWithStatus[]; replayed?: boolean };
  listBookings: (filters: { sessionId: string; email?: string }) => BookingRecord[];
  getBookingByRef: (bookingRef: string, sessionId: string) => BookingRecord;
  cancelBooking: (bookingRef: string, sessionId: string) => { booking: BookingRecord };
  close: () => void;
}

function makeShowtimePrimaryId(showId: string, showtimeCode: string): string {
  return `${showId}::${showtimeCode}`;
}

function makeHallId(venueId: string, auditoriumName: string): string {
  const slug = auditoriumName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `${venueId}__${slug}`;
}

function generateBookingRef(): string {
  const bytes = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `SM-${bytes}`;
}

function stripControlChars(input: string): string {
  return input.replace(/[\u0000-\u001F\u007F]/g, '').trim();
}

export function createSeatMapDatabase(
  dbFilePath?: string,
  options?: SeatMapDbOptions,
): SeatMapDatabase {
  const resolvedPath =
    dbFilePath ?? path.resolve(process.cwd(), 'data', 'seatmap.db');
  const holdDurationMs = options?.holdDurationMs ?? HOLD_DURATION_MS;
  const nowFn = options?.now ?? (() => Date.now());

  if (resolvedPath !== ':memory:') {
    const dir = path.dirname(resolvedPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(resolvedPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  // Detect pre-normalization legacy schema and preserve existing bookings
  const legacyBookingsExists = Boolean(
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'bookings'",
      )
      .get(),
  );
  const venuesTableExists = Boolean(
    db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'venues'",
      )
      .get(),
  );

  let legacyRowsToMigrate: Array<{
    booking: Record<string, unknown>;
    seats: Array<Record<string, unknown>>;
  }> = [];

  if (legacyBookingsExists && !venuesTableExists) {
    const oldBookings = db
      .prepare('SELECT * FROM bookings')
      .all() as Array<Record<string, unknown>>;
    const oldBookedSeatsExists = Boolean(
      db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'booked_seats'",
        )
        .get(),
    );
    for (const b of oldBookings) {
      const seatRows = oldBookedSeatsExists
        ? (db
            .prepare('SELECT * FROM booked_seats WHERE booking_ref = ?')
            .all(String(b.booking_ref)) as Array<Record<string, unknown>>)
        : [];
      legacyRowsToMigrate.push({ booking: b, seats: seatRows });
    }
    db.exec(`
      DROP TABLE IF EXISTS booked_seats;
      DROP TABLE IF EXISTS seat_holds;
      DROP TABLE IF EXISTS bookings;
    `);
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS venues (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      booking_type TEXT NOT NULL CHECK (booking_type IN ('cinema', 'theatre', 'event')),
      booking_type_label TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS halls (
      id TEXT PRIMARY KEY,
      venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      screen_label TEXT NOT NULL,
      rows_json TEXT NOT NULL,
      seats_per_row INTEGER NOT NULL CHECK (seats_per_row > 0),
      aisle_after_json TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_halls_venue
      ON halls (venue_id);

    CREATE TABLE IF NOT EXISTS shows (
      id TEXT PRIMARY KEY,
      venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
      booking_type TEXT NOT NULL CHECK (booking_type IN ('cinema', 'theatre', 'event')),
      booking_type_label TEXT NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      genre TEXT NOT NULL DEFAULT '',
      language TEXT NOT NULL DEFAULT 'English',
      rating TEXT NOT NULL DEFAULT 'All Ages',
      duration_label TEXT NOT NULL,
      poster_url TEXT NOT NULL DEFAULT '',
      amenities_json TEXT NOT NULL DEFAULT '[]',
      aisle_after_json TEXT NOT NULL,
      rows_json TEXT NOT NULL,
      seats_per_row INTEGER NOT NULL CHECK (seats_per_row > 0),
      standard_price REAL NOT NULL CHECK (standard_price >= 0),
      premium_price REAL NOT NULL CHECK (premium_price >= 0),
      accessible_price REAL NOT NULL CHECK (accessible_price >= 0)
    );

    CREATE INDEX IF NOT EXISTS idx_shows_venue_type
      ON shows (booking_type, venue_id);

    CREATE TABLE IF NOT EXISTS showtimes (
      id TEXT PRIMARY KEY,
      show_id TEXT NOT NULL REFERENCES shows(id) ON DELETE CASCADE,
      hall_id TEXT NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
      showtime_code TEXT NOT NULL,
      date_iso TEXT NOT NULL,
      date_label TEXT NOT NULL,
      time_label TEXT NOT NULL,
      UNIQUE (show_id, showtime_code)
    );

    CREATE INDEX IF NOT EXISTS idx_showtimes_show
      ON showtimes (show_id, date_iso);

    CREATE TABLE IF NOT EXISTS seats (
      id TEXT PRIMARY KEY,
      show_id TEXT NOT NULL REFERENCES shows(id) ON DELETE CASCADE,
      hall_id TEXT NOT NULL REFERENCES halls(id) ON DELETE CASCADE,
      row_label TEXT NOT NULL,
      row_index INTEGER NOT NULL CHECK (row_index >= 0),
      seat_number INTEGER NOT NULL CHECK (seat_number > 0),
      code TEXT NOT NULL,
      segment_index INTEGER NOT NULL CHECK (segment_index >= 0),
      aisle_left INTEGER NOT NULL CHECK (aisle_left IN (0, 1)),
      aisle_right INTEGER NOT NULL CHECK (aisle_right IN (0, 1)),
      category TEXT NOT NULL CHECK (category IN ('standard', 'premium', 'accessible')),
      price REAL NOT NULL CHECK (price >= 0),
      accessible INTEGER NOT NULL CHECK (accessible IN (0, 1)),
      is_blocked INTEGER NOT NULL DEFAULT 0 CHECK (is_blocked IN (0, 1)),
      UNIQUE (show_id, row_label, seat_number)
    );

    CREATE INDEX IF NOT EXISTS idx_seats_show_order
      ON seats (show_id, row_index, seat_number);

    CREATE TABLE IF NOT EXISTS seat_holds (
      showtime_id TEXT NOT NULL REFERENCES showtimes(id) ON DELETE CASCADE,
      seat_id TEXT NOT NULL REFERENCES seats(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL,
      PRIMARY KEY (showtime_id, seat_id)
    );

    CREATE INDEX IF NOT EXISTS idx_seat_holds_expiry
      ON seat_holds (expires_at);

    CREATE INDEX IF NOT EXISTS idx_seat_holds_session
      ON seat_holds (showtime_id, session_id);

    CREATE TABLE IF NOT EXISTS bookings (
      booking_ref TEXT PRIMARY KEY,
      showtime_id TEXT NOT NULL REFERENCES showtimes(id),
      session_id TEXT NOT NULL,
      idempotency_key TEXT,
      attendee_name TEXT NOT NULL,
      attendee_email TEXT NOT NULL,
      attendee_phone TEXT NOT NULL,
      delivery_method TEXT NOT NULL CHECK (delivery_method IN ('mobile_qr', 'will_call')),
      payment_summary TEXT NOT NULL,
      subtotal REAL NOT NULL CHECK (subtotal >= 0),
      service_fee REAL NOT NULL CHECK (service_fee >= 0),
      total REAL NOT NULL CHECK (total >= 0),
      status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK (status IN ('CONFIRMED', 'CANCELLED')),
      is_seed INTEGER NOT NULL DEFAULT 0 CHECK (is_seed IN (0, 1)),
      created_at TEXT NOT NULL,
      cancelled_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_showtime
      ON bookings (showtime_id);

    CREATE INDEX IF NOT EXISTS idx_bookings_email
      ON bookings (attendee_email);

    CREATE INDEX IF NOT EXISTS idx_bookings_user_list
      ON bookings (is_seed, session_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS booking_seats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_ref TEXT NOT NULL REFERENCES bookings(booking_ref) ON DELETE CASCADE,
      showtime_id TEXT NOT NULL REFERENCES showtimes(id),
      seat_id TEXT NOT NULL REFERENCES seats(id),
      price REAL NOT NULL CHECK (price >= 0),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'RELEASED'))
    );

    CREATE INDEX IF NOT EXISTS idx_booking_seats_ref
      ON booking_seats (booking_ref);

    CREATE UNIQUE INDEX IF NOT EXISTS idx_booking_seats_active_unique
      ON booking_seats (showtime_id, seat_id)
      WHERE status = 'ACTIVE';
  `);

  // Idempotent column migrations for existing DB files on disk
  const showColumns = (
    db.prepare('PRAGMA table_info(shows)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  const missingShowColumns: Array<[string, string]> = [
    ['description', "TEXT NOT NULL DEFAULT ''"],
    ['genre', "TEXT NOT NULL DEFAULT ''"],
    ['language', "TEXT NOT NULL DEFAULT 'English'"],
    ['rating', "TEXT NOT NULL DEFAULT 'All Ages'"],
    ['poster_url', "TEXT NOT NULL DEFAULT ''"],
    ['amenities_json', "TEXT NOT NULL DEFAULT '[]'"],
  ];
  for (const [col, def] of missingShowColumns) {
    if (!showColumns.includes(col)) {
      db.exec(`ALTER TABLE shows ADD COLUMN ${col} ${def};`);
    }
  }

  const bookingColumns = (
    db.prepare('PRAGMA table_info(bookings)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!bookingColumns.includes('idempotency_key')) {
    db.exec('ALTER TABLE bookings ADD COLUMN idempotency_key TEXT;');
  }
  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_idempotency
      ON bookings (session_id, idempotency_key)
      WHERE idempotency_key IS NOT NULL;
  `);

  function withTransaction<T>(fn: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // Ignore rollback error
      }
      throw err;
    }
  }

  // Sync catalog rows & seed initial baseline reservations if empty
  const showCountRow = db
    .prepare('SELECT COUNT(*) AS cnt FROM shows')
    .get() as { cnt: number };

  if (showCountRow.cnt === 0) {
    withTransaction(() => {
      const insertVenue = db.prepare(
        'INSERT OR IGNORE INTO venues (id, name, city, booking_type, booking_type_label) VALUES (?, ?, ?, ?, ?)',
      );
      const insertHall = db.prepare(
        'INSERT OR IGNORE INTO halls (id, venue_id, name, screen_label, rows_json, seats_per_row, aisle_after_json) VALUES (?, ?, ?, ?, ?, ?, ?)',
      );
      const insertShow = db.prepare(`
        INSERT INTO shows (
          id, venue_id, booking_type, booking_type_label, title, subtitle,
          description, genre, language, rating, duration_label, poster_url,
          amenities_json, aisle_after_json, rows_json, seats_per_row,
          standard_price, premium_price, accessible_price
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertShowtime = db.prepare(`
        INSERT INTO showtimes (
          id, show_id, hall_id, showtime_code, date_iso, date_label, time_label
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `);
      const insertSeat = db.prepare(`
        INSERT INTO seats (
          id, show_id, hall_id, row_label, row_index, seat_number, code,
          segment_index, aisle_left, aisle_right, category, price, accessible, is_blocked
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      const insertSeedBooking = db.prepare(`
        INSERT INTO bookings (
          booking_ref, showtime_id, session_id, attendee_name, attendee_email,
          attendee_phone, delivery_method, payment_summary, subtotal, service_fee,
          total, status, is_seed, created_at
        ) VALUES (?, ?, ?, ?, ?, '', 'mobile_qr', 'Venue Baseline Allocation', ?, ?, ?, 'CONFIRMED', 1, ?)
      `);
      const insertSeedSeat = db.prepare(`
        INSERT OR IGNORE INTO booking_seats (
          booking_ref, showtime_id, seat_id, price, status
        ) VALUES (?, ?, ?, ?, 'ACTIVE')
      `);

      for (const show of SHOW_CATALOG) {
        insertVenue.run(
          show.venueId,
          show.venueName,
          show.city,
          show.bookingType,
          show.bookingTypeLabel,
        );

        const rowsJson = JSON.stringify(show.rows);
        const aislesJson = JSON.stringify(show.aisleAfterSeats);

        let primaryHallId = '';
        for (const st of show.showtimes) {
          const hallId = makeHallId(show.venueId, st.auditoriumName);
          if (!primaryHallId) primaryHallId = hallId;
          insertHall.run(
            hallId,
            show.venueId,
            st.auditoriumName,
            st.screenLabel,
            rowsJson,
            show.seatsPerRow,
            aislesJson,
          );
        }

        insertShow.run(
          show.id,
          show.venueId,
          show.bookingType,
          show.bookingTypeLabel,
          show.title,
          show.subtitle,
          show.description,
          show.genre,
          show.language,
          show.rating,
          show.durationLabel,
          show.posterUrl,
          JSON.stringify(show.amenities),
          aislesJson,
          rowsJson,
          show.seatsPerRow,
          show.standardPrice,
          show.premiumPrice,
          show.accessiblePrice,
        );

        for (const seat of show.seats) {
          insertSeat.run(
            seat.id,
            show.id,
            primaryHallId,
            seat.rowLabel,
            seat.rowIndex,
            seat.seatNumber,
            seat.code,
            seat.segmentIndex,
            seat.aisleLeft ? 1 : 0,
            seat.aisleRight ? 1 : 0,
            seat.category,
            seat.price,
            seat.accessible ? 1 : 0,
            seat.defaultBlocked ? 1 : 0,
          );
        }

        const defaultBookedSeats = show.seats.filter((s) => s.defaultBooked);
        const baselineTotals = computeOrderTotals(defaultBookedSeats);

        for (const st of show.showtimes) {
          const hallId = makeHallId(show.venueId, st.auditoriumName);
          const showtimePk = makeShowtimePrimaryId(show.id, st.id);
          insertShowtime.run(
            showtimePk,
            show.id,
            hallId,
            st.id,
            st.dateISO,
            st.dateLabel,
            st.timeLabel,
          );

          if (defaultBookedSeats.length > 0) {
            const seedRef = `SEED-${showtimePk}`;
            insertSeedBooking.run(
              seedRef,
              showtimePk,
              'system-seed',
              'Box Office Allocation',
              'boxoffice@seatmap.local',
              baselineTotals.subtotal,
              baselineTotals.serviceFee,
              baselineTotals.total,
              new Date(nowFn()).toISOString(),
            );
            for (const seat of defaultBookedSeats) {
              insertSeedSeat.run(seedRef, showtimePk, seat.id, seat.price);
            }
          }
        }
      }

      for (const entry of legacyRowsToMigrate) {
        const b = entry.booking;
        const showtimePk = String(b.showtime_key || '');
        const existsShowtime = db
          .prepare('SELECT 1 FROM showtimes WHERE id = ?')
          .get(showtimePk);
        if (!existsShowtime) continue;

        db.prepare(`
          INSERT OR IGNORE INTO bookings (
            booking_ref, showtime_id, session_id, attendee_name, attendee_email,
            attendee_phone, delivery_method, payment_summary, subtotal, service_fee,
            total, status, is_seed, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
        `).run(
          String(b.booking_ref),
          showtimePk,
          String(b.session_id || 'legacy'),
          String(b.attendee_name || 'Guest'),
          String(b.attendee_email || 'guest@example.com'),
          String(b.attendee_phone || ''),
          b.delivery_method === 'will_call' ? 'will_call' : 'mobile_qr',
          String(b.payment_summary || 'Card'),
          Number(b.subtotal || 0),
          Number(b.service_fee || 0),
          Number(b.total || 0),
          b.status === 'CANCELLED' ? 'CANCELLED' : 'CONFIRMED',
          String(b.created_at || new Date(nowFn()).toISOString()),
        );

        for (const s of entry.seats) {
          const seatId = String(s.seat_id);
          const seatRow = db
            .prepare('SELECT 1 FROM seats WHERE id = ?')
            .get(seatId);
          if (!seatRow) continue;
          db.prepare(`
            INSERT OR IGNORE INTO booking_seats (
              booking_ref, showtime_id, seat_id, price, status
            ) VALUES (?, ?, ?, ?, ?)
          `).run(
            String(b.booking_ref),
            showtimePk,
            seatId,
            Number(s.price || 0),
            b.status === 'CANCELLED' ? 'RELEASED' : 'ACTIVE',
          );
        }
      }
    });
  } else {
    // Sync enriched catalog attributes (poster_url, genre, description, etc.) on existing DBs
    const updateShowMeta = db.prepare(`
      UPDATE shows
      SET title = ?, subtitle = ?, description = ?, genre = ?, language = ?,
          rating = ?, poster_url = ?, amenities_json = ?
      WHERE id = ?
    `);
    withTransaction(() => {
      for (const show of SHOW_CATALOG) {
        updateShowMeta.run(
          show.title,
          show.subtitle,
          show.description,
          show.genre,
          show.language,
          show.rating,
          show.posterUrl,
          JSON.stringify(show.amenities),
          show.id,
        );
      }
    });
  }

  const purgeExpiredHoldsStmt = db.prepare(
    'DELETE FROM seat_holds WHERE expires_at <= ?',
  );
  const selectHoldsStmt = db.prepare(
    'SELECT seat_id, session_id, expires_at FROM seat_holds WHERE showtime_id = ? AND expires_at > ?',
  );
  const selectActiveBookedSeatsStmt = db.prepare(
    "SELECT seat_id FROM booking_seats WHERE showtime_id = ? AND status = 'ACTIVE'",
  );
  const deleteSessionHoldsStmt = db.prepare(
    'DELETE FROM seat_holds WHERE showtime_id = ? AND session_id = ?',
  );
  const insertHoldStmt = db.prepare(
    'INSERT INTO seat_holds (showtime_id, seat_id, session_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
  );
  const insertBookingStmt = db.prepare(`
    INSERT INTO bookings (
      booking_ref, showtime_id, session_id, idempotency_key, attendee_name, attendee_email,
      attendee_phone, delivery_method, payment_summary, subtotal, service_fee,
      total, status, is_seed, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CONFIRMED', 0, ?)
  `);
  const insertBookingSeatStmt = db.prepare(`
    INSERT INTO booking_seats (
      booking_ref, showtime_id, seat_id, price, status
    ) VALUES (?, ?, ?, ?, 'ACTIVE')
  `);

  function loadShowFromDb(showId: string): VenueShow {
    const showRow = db
      .prepare(`
        SELECT s.*, v.name AS venue_name, v.city AS venue_city
        FROM shows s
        JOIN venues v ON v.id = s.venue_id
        WHERE s.id = ?
      `)
      .get(showId) as
      | {
          id: string;
          venue_id: string;
          venue_name: string;
          venue_city: string;
          booking_type: BookingType;
          booking_type_label: string;
          title: string;
          subtitle: string;
          description: string;
          genre: string;
          language: string;
          rating: string;
          duration_label: string;
          poster_url: string;
          amenities_json: string;
          aisle_after_json: string;
          rows_json: string;
          seats_per_row: number;
          standard_price: number;
          premium_price: number;
          accessible_price: number;
        }
      | undefined;

    if (!showRow) {
      throw new NotFoundError('Requested event or show was not found.');
    }

    const showtimeRows = db
      .prepare(`
        SELECT st.showtime_code, st.date_iso, st.date_label, st.time_label,
               h.name AS auditorium_name, h.screen_label
        FROM showtimes st
        JOIN halls h ON h.id = st.hall_id
        WHERE st.show_id = ?
        ORDER BY st.date_iso ASC, st.id ASC
      `)
      .all(showId) as Array<{
      showtime_code: string;
      date_iso: string;
      date_label: string;
      time_label: string;
      auditorium_name: string;
      screen_label: string;
    }>;

    const seatRows = db
      .prepare(
        'SELECT * FROM seats WHERE show_id = ? ORDER BY row_index ASC, seat_number ASC',
      )
      .all(showId) as Array<{
      id: string;
      row_label: string;
      row_index: number;
      seat_number: number;
      code: string;
      segment_index: number;
      aisle_left: number;
      aisle_right: number;
      category: SeatCategory;
      price: number;
      accessible: number;
      is_blocked: number;
    }>;

    const showtimes: ShowtimeOption[] = showtimeRows.map((st) => ({
      id: st.showtime_code,
      dateISO: st.date_iso,
      dateLabel: st.date_label,
      timeLabel: st.time_label,
      auditoriumName: st.auditorium_name,
      screenLabel: st.screen_label,
    }));

    const seats: SeatDefinition[] = seatRows.map((s) => ({
      id: s.id,
      rowLabel: s.row_label,
      rowIndex: s.row_index,
      seatNumber: s.seat_number,
      code: s.code,
      segmentIndex: s.segment_index,
      aisleLeft: s.aisle_left === 1,
      aisleRight: s.aisle_right === 1,
      category: s.category,
      price: s.price,
      accessible: s.accessible === 1,
      defaultBooked: false,
      defaultBlocked: s.is_blocked === 1,
    }));

    return {
      id: showRow.id,
      bookingType: showRow.booking_type,
      bookingTypeLabel: showRow.booking_type_label,
      venueId: showRow.venue_id,
      venueName: showRow.venue_name,
      city: showRow.venue_city,
      title: showRow.title,
      subtitle: showRow.subtitle,
      description: showRow.description,
      genre: showRow.genre,
      language: showRow.language,
      rating: showRow.rating,
      durationLabel: showRow.duration_label,
      posterUrl: showRow.poster_url,
      amenities: JSON.parse(showRow.amenities_json || '[]') as string[],
      aisleAfterSeats: JSON.parse(showRow.aisle_after_json) as number[],
      standardPrice: showRow.standard_price,
      premiumPrice: showRow.premium_price,
      accessiblePrice: showRow.accessible_price,
      rows: JSON.parse(showRow.rows_json) as string[],
      seatsPerRow: showRow.seats_per_row,
      showtimes,
      seats,
    };
  }

  function resolveShowAndShowtime(eventId: string, showtimeCode: string) {
    if (!eventId || !showtimeCode) {
      throw new NotFoundError('Show and showtime identifiers are required.');
    }
    const showtimeRow = db
      .prepare(`
        SELECT st.id AS showtime_pk, st.show_id, st.showtime_code,
               st.date_iso, st.date_label, st.time_label,
               h.name AS auditorium_name, h.screen_label
        FROM showtimes st
        JOIN halls h ON h.id = st.hall_id
        WHERE st.show_id = ? AND st.showtime_code = ?
      `)
      .get(eventId, showtimeCode) as
      | {
          showtime_pk: string;
          show_id: string;
          showtime_code: string;
          date_iso: string;
          date_label: string;
          time_label: string;
          auditorium_name: string;
          screen_label: string;
        }
      | undefined;

    if (!showtimeRow) {
      const showExists = db
        .prepare('SELECT 1 FROM shows WHERE id = ?')
        .get(eventId);
      if (!showExists) {
        throw new NotFoundError('Requested event or show was not found.');
      }
      throw new NotFoundError('Requested showtime was not found.');
    }

    const show = loadShowFromDb(eventId);
    const showtime: ShowtimeOption = {
      id: showtimeRow.showtime_code,
      dateISO: showtimeRow.date_iso,
      dateLabel: showtimeRow.date_label,
      timeLabel: showtimeRow.time_label,
      auditoriumName: showtimeRow.auditorium_name,
      screenLabel: showtimeRow.screen_label,
    };
    return { show, showtime, showtimePk: showtimeRow.showtime_pk };
  }

  function listVenues(): VenueSummary[] {
    const venueRows = db
      .prepare('SELECT * FROM venues ORDER BY booking_type, name')
      .all() as Array<{
      id: string;
      name: string;
      city: string;
      booking_type: BookingType;
      booking_type_label: string;
    }>;

    const hallStmt = db.prepare(
      'SELECT id, name, screen_label, seats_per_row, aisle_after_json FROM halls WHERE venue_id = ? ORDER BY name',
    );

    return venueRows.map((v) => {
      const hallRows = hallStmt.all(v.id) as Array<{
        id: string;
        name: string;
        screen_label: string;
        seats_per_row: number;
        aisle_after_json: string;
      }>;
      return {
        id: v.id,
        name: v.name,
        city: v.city,
        bookingType: v.booking_type,
        bookingTypeLabel: v.booking_type_label,
        halls: hallRows.map((h) => ({
          id: h.id,
          name: h.name,
          screenLabel: h.screen_label,
          seatsPerRow: h.seats_per_row,
          aisleAfterSeats: JSON.parse(h.aisle_after_json) as number[],
        })),
      };
    });
  }

  function listShows(filters?: { bookingType?: string; venueId?: string }): VenueShow[] {
    const clauses: string[] = [];
    const params: string[] = [];

    if (filters?.bookingType) {
      clauses.push('booking_type = ?');
      params.push(filters.bookingType);
    }
    if (filters?.venueId) {
      clauses.push('venue_id = ?');
      params.push(filters.venueId);
    }

    const sql =
      clauses.length > 0
        ? `SELECT id FROM shows WHERE ${clauses.join(' AND ')} ORDER BY rowid ASC`
        : 'SELECT id FROM shows ORDER BY rowid ASC';

    const rows = db.prepare(sql).all(...params) as Array<{ id: string }>;
    return rows.map((r) => loadShowFromDb(r.id));
  }

  function buildInventorySnapshot(
    show: VenueShow,
    showtimePk: string,
    sessionId: string,
    now: number,
  ) {
    const holdRows = selectHoldsStmt.all(showtimePk, now) as Array<{
      seat_id: string;
      session_id: string;
      expires_at: number;
    }>;
    const bookedRows = selectActiveBookedSeatsStmt.all(showtimePk) as Array<{
      seat_id: string;
    }>;

    const holdMap = new Map<string, { sessionId: string; expiresAt: number }>();
    let sessionHoldExpiresAt: number | null = null;
    for (const row of holdRows) {
      holdMap.set(row.seat_id, {
        sessionId: row.session_id,
        expiresAt: row.expires_at,
      });
      if (row.session_id === sessionId) {
        sessionHoldExpiresAt =
          sessionHoldExpiresAt === null
            ? row.expires_at
            : Math.min(sessionHoldExpiresAt, row.expires_at);
      }
    }

    const dbBookedSet = new Set(bookedRows.map((r) => r.seat_id));

    const counts = {
      available: 0,
      selected: 0,
      held: 0,
      booked: 0,
      blocked: 0,
    };

    const seats: SeatWithStatus[] = show.seats.map((seat) => {
      if (seat.defaultBlocked) {
        counts.blocked += 1;
        return {
          ...seat,
          status: 'blocked',
          heldByCurrentSession: false,
          holdExpiresAt: null,
        };
      }
      if (dbBookedSet.has(seat.id)) {
        counts.booked += 1;
        return {
          ...seat,
          status: 'booked',
          heldByCurrentSession: false,
          holdExpiresAt: null,
        };
      }
      const hold = holdMap.get(seat.id);
      if (hold) {
        if (hold.sessionId === sessionId) {
          counts.selected += 1;
          return {
            ...seat,
            status: 'selected',
            heldByCurrentSession: true,
            holdExpiresAt: hold.expiresAt,
          };
        }
        counts.held += 1;
        return {
          ...seat,
          status: 'held',
          heldByCurrentSession: false,
          holdExpiresAt: hold.expiresAt,
        };
      }
      counts.available += 1;
      return {
        ...seat,
        status: 'available',
        heldByCurrentSession: false,
        holdExpiresAt: null,
      };
    });

    return { seats, sessionHoldExpiresAt, counts };
  }

  function validateSessionId(sessionId: string): string {
    if (typeof sessionId !== 'string') {
      throw new ValidationError('A valid session identifier is required.');
    }
    const clean = sessionId.trim();
    if (!/^[A-Za-z0-9_-]{4,128}$/.test(clean)) {
      throw new ValidationError(
        'Session identifier must be 4–128 alphanumeric, hyphen, or underscore characters.',
      );
    }
    return clean;
  }

  function getShowtimeInventory(
    eventId: string,
    showtimeCode: string,
    sessionId: string,
  ) {
    const cleanSession = validateSessionId(sessionId);
    const { show, showtimePk } = resolveShowAndShowtime(eventId, showtimeCode);
    const now = nowFn();
    purgeExpiredHoldsStmt.run(now);
    const snapshot = buildInventorySnapshot(show, showtimePk, cleanSession, now);
    return { show, serverTimeMs: now, ...snapshot };
  }

  function holdSeats(params: {
    eventId: string;
    showtimeId: string;
    sessionId: string;
    seatIds: string[];
  }) {
    const { eventId, showtimeId, sessionId, seatIds } = params;
    const cleanSession = validateSessionId(sessionId);

    if (!Array.isArray(seatIds)) {
      throw new ValidationError('seatIds must be an array of seat identifiers.');
    }
    const uniqueSeatIds = [
      ...new Set(seatIds.map((id) => String(id).trim()).filter(Boolean)),
    ];
    if (uniqueSeatIds.length > 8) {
      throw new ValidationError('A maximum of 8 seats can be held per reservation.');
    }

    const { show, showtimePk } = resolveShowAndShowtime(eventId, showtimeId);
    const seatById = new Map(show.seats.map((s) => [s.id, s]));
    for (const id of uniqueSeatIds) {
      if (!seatById.has(id)) {
        throw new ValidationError(`Invalid seat identifier for this show: ${id}`);
      }
    }

    const now = nowFn();
    const expiresAt = uniqueSeatIds.length > 0 ? now + holdDurationMs : null;

    return withTransaction(() => {
      purgeExpiredHoldsStmt.run(now);

      if (uniqueSeatIds.length === 0) {
        deleteSessionHoldsStmt.run(showtimePk, cleanSession);
        const snapshot = buildInventorySnapshot(
          show,
          showtimePk,
          cleanSession,
          now,
        );
        return {
          expiresAt: null,
          holdDurationMs,
          serverTimeMs: now,
          seats: snapshot.seats,
        };
      }

      const bookedRows = selectActiveBookedSeatsStmt.all(showtimePk) as Array<{
        seat_id: string;
      }>;
      const bookedSet = new Set(bookedRows.map((r) => r.seat_id));

      const holdRows = selectHoldsStmt.all(showtimePk, now) as Array<{
        seat_id: string;
        session_id: string;
      }>;
      const otherHeldSet = new Set(
        holdRows
          .filter((r) => r.session_id !== cleanSession)
          .map((r) => r.seat_id),
      );

      const conflicts: string[] = [];
      for (const id of uniqueSeatIds) {
        const seat = seatById.get(id)!;
        if (seat.defaultBlocked || bookedSet.has(id) || otherHeldSet.has(id)) {
          conflicts.push(id);
        }
      }

      if (conflicts.length > 0) {
        throw new BookingConflictError(
          'One or more selected seats are already held or booked.',
          conflicts,
          'SEAT_UNAVAILABLE',
        );
      }

      deleteSessionHoldsStmt.run(showtimePk, cleanSession);
      for (const id of uniqueSeatIds) {
        insertHoldStmt.run(showtimePk, id, cleanSession, now, expiresAt!);
      }

      const snapshot = buildInventorySnapshot(
        show,
        showtimePk,
        cleanSession,
        now,
      );
      return {
        expiresAt,
        holdDurationMs,
        serverTimeMs: now,
        seats: snapshot.seats,
      };
    });
  }

  function releaseHolds(params: {
    eventId: string;
    showtimeId: string;
    sessionId: string;
    seatIds?: string[];
  }) {
    const cleanSession = validateSessionId(params.sessionId);
    const { show, showtimePk } = resolveShowAndShowtime(
      params.eventId,
      params.showtimeId,
    );
    const now = nowFn();

    withTransaction(() => {
      purgeExpiredHoldsStmt.run(now);
      if (params.seatIds && params.seatIds.length > 0) {
        const delOne = db.prepare(
          'DELETE FROM seat_holds WHERE showtime_id = ? AND session_id = ? AND seat_id = ?',
        );
        for (const sid of params.seatIds) {
          delOne.run(showtimePk, cleanSession, sid);
        }
      } else {
        deleteSessionHoldsStmt.run(showtimePk, cleanSession);
      }
    });

    const snapshot = buildInventorySnapshot(show, showtimePk, cleanSession, now);
    return { seats: snapshot.seats, serverTimeMs: now };
  }

  function confirmBooking(params: {
    eventId: string;
    showtimeId: string;
    sessionId: string;
    seatIds: string[];
    attendeeName: string;
    attendeeEmail: string;
    attendeePhone: string;
    deliveryMethod: DeliveryMethod;
    paymentSummary: string;
    idempotencyKey?: string;
  }) {
    const {
      eventId,
      showtimeId,
      sessionId,
      seatIds,
      attendeeName,
      attendeeEmail,
      attendeePhone,
      deliveryMethod,
      paymentSummary,
      idempotencyKey,
    } = params;

    const cleanSession = validateSessionId(sessionId);
    const cleanName = stripControlChars(attendeeName || '');
    const cleanEmail = stripControlChars(attendeeEmail || '');
    const cleanPhone = stripControlChars(attendeePhone || '');
    const cleanPayment =
      stripControlChars(paymentSummary || '').slice(0, 80) || 'Card ending in 4242';
    const cleanIdempotency =
      idempotencyKey && /^[A-Za-z0-9_.:-]{8,128}$/.test(idempotencyKey.trim())
        ? idempotencyKey.trim()
        : null;

    if (cleanName.length < 2 || cleanName.length > 100) {
      throw new ValidationError('Attendee full name must be 2–100 characters.');
    }
    if (
      cleanEmail.length > 160 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)
    ) {
      throw new ValidationError('A valid email address is required.');
    }
    if (
      cleanPhone.length > 30 ||
      (cleanPhone.length > 0 && !/^[0-9+().\s-]+$/.test(cleanPhone))
    ) {
      throw new ValidationError('Phone number contains invalid characters.');
    }
    if (deliveryMethod !== 'mobile_qr' && deliveryMethod !== 'will_call') {
      throw new ValidationError('Delivery method must be mobile_qr or will_call.');
    }
    if (!Array.isArray(seatIds)) {
      throw new ValidationError('seatIds must be an array.');
    }

    const uniqueSeatIds = [
      ...new Set(seatIds.map((id) => String(id).trim()).filter(Boolean)),
    ];
    if (uniqueSeatIds.length === 0 || uniqueSeatIds.length > 8) {
      throw new ValidationError('Select between 1 and 8 seats to complete booking.');
    }

    const { show, showtime, showtimePk } = resolveShowAndShowtime(
      eventId,
      showtimeId,
    );
    const seatById = new Map(show.seats.map((s) => [s.id, s]));
    const requestedSeats = uniqueSeatIds.map((id) => {
      const found = seatById.get(id);
      if (!found) {
        throw new ValidationError(`Invalid seat identifier for this show: ${id}`);
      }
      return found;
    });

    const now = nowFn();

    return withTransaction(() => {
      // Idempotency replay guard: if same session + key already committed, return existing booking
      if (cleanIdempotency) {
        const existingIdem = db
          .prepare(
            `${bookingSelectBase} WHERE b.session_id = ? AND b.idempotency_key = ? AND b.is_seed = 0`,
          )
          .get(cleanSession, cleanIdempotency) as
          | Parameters<typeof hydrateBookingRow>[0]
          | undefined;
        if (existingIdem) {
          const snapshot = buildInventorySnapshot(
            show,
            showtimePk,
            cleanSession,
            now,
          );
          return {
            booking: hydrateBookingRow(existingIdem),
            seats: snapshot.seats,
            replayed: true,
          };
        }
      }

      const rawHoldsStmt = db.prepare(
        'SELECT seat_id, session_id, expires_at FROM seat_holds WHERE showtime_id = ?',
      );
      const rawHolds = rawHoldsStmt.all(showtimePk) as Array<{
        seat_id: string;
        session_id: string;
        expires_at: number;
      }>;
      const rawHoldMap = new Map<
        string,
        { sessionId: string; expiresAt: number }
      >();
      for (const h of rawHolds) {
        rawHoldMap.set(h.seat_id, {
          sessionId: h.session_id,
          expiresAt: h.expires_at,
        });
      }

      purgeExpiredHoldsStmt.run(now);

      const bookedRows = selectActiveBookedSeatsStmt.all(showtimePk) as Array<{
        seat_id: string;
      }>;
      const bookedSet = new Set(bookedRows.map((r) => r.seat_id));

      const activeHolds = selectHoldsStmt.all(showtimePk, now) as Array<{
        seat_id: string;
        session_id: string;
      }>;
      const activeHoldOwner = new Map(
        activeHolds.map((h) => [h.seat_id, h.session_id]),
      );

      const unavailableConflicts: string[] = [];
      const expiredHoldSeats: string[] = [];
      const missingHoldSeats: string[] = [];

      for (const seat of requestedSeats) {
        if (seat.defaultBlocked || bookedSet.has(seat.id)) {
          unavailableConflicts.push(seat.id);
          continue;
        }
        const owner = activeHoldOwner.get(seat.id);
        if (owner && owner !== cleanSession) {
          unavailableConflicts.push(seat.id);
          continue;
        }
        if (owner !== cleanSession) {
          const prevHold = rawHoldMap.get(seat.id);
          if (
            prevHold &&
            prevHold.sessionId === cleanSession &&
            prevHold.expiresAt <= now
          ) {
            expiredHoldSeats.push(seat.id);
          } else {
            missingHoldSeats.push(seat.id);
          }
        }
      }

      if (unavailableConflicts.length > 0) {
        throw new BookingConflictError(
          'One or more requested seats were already booked or held by another customer.',
          unavailableConflicts,
          'SEAT_UNAVAILABLE',
        );
      }

      if (expiredHoldSeats.length > 0) {
        throw new HoldExpiredError(
          'Your temporary seat hold has expired. Please re-select your seats to verify availability.',
          expiredHoldSeats,
          'HOLD_EXPIRED',
        );
      }

      if (missingHoldSeats.length > 0) {
        throw new HoldExpiredError(
          'Seats must have an active temporary hold for your session before confirmation.',
          missingHoldSeats,
          'HOLD_REQUIRED',
        );
      }

      const totals = computeOrderTotals(requestedSeats);
      const bookingRef = generateBookingRef();
      const createdAt = new Date(now).toISOString();
      const showtimeLabel = `${showtime.dateLabel} · ${showtime.timeLabel}`;

      insertBookingStmt.run(
        bookingRef,
        showtimePk,
        cleanSession,
        cleanIdempotency,
        cleanName,
        cleanEmail,
        cleanPhone,
        deliveryMethod,
        cleanPayment,
        totals.subtotal,
        totals.serviceFee,
        totals.total,
        createdAt,
      );

      const sortedSeats = [...requestedSeats].sort((a, b) =>
        a.rowIndex !== b.rowIndex
          ? a.rowIndex - b.rowIndex
          : a.seatNumber - b.seatNumber,
      );

      const bookedSnapshots: BookedSeatSnapshot[] = [];
      for (const seat of sortedSeats) {
        insertBookingSeatStmt.run(bookingRef, showtimePk, seat.id, seat.price);
        bookedSnapshots.push({
          id: seat.id,
          rowLabel: seat.rowLabel,
          seatNumber: seat.seatNumber,
          code: seat.code,
          category: seat.category,
          price: seat.price,
          seatStatus: 'ACTIVE',
        });
      }

      const delSeatHoldStmt = db.prepare(
        'DELETE FROM seat_holds WHERE showtime_id = ? AND session_id = ? AND seat_id = ?',
      );
      for (const seat of sortedSeats) {
        delSeatHoldStmt.run(showtimePk, cleanSession, seat.id);
      }

      const booking: BookingRecord = {
        bookingRef,
        eventId: show.id,
        showtimeId: showtime.id,
        bookingType: show.bookingType,
        eventTitle: show.title,
        venueName: show.venueName,
        auditoriumName: showtime.auditoriumName,
        showtimeLabel,
        attendeeName: cleanName,
        attendeeEmail: cleanEmail,
        attendeePhone: cleanPhone,
        deliveryMethod,
        paymentSummary: cleanPayment,
        seats: bookedSnapshots,
        subtotal: totals.subtotal,
        serviceFee: totals.serviceFee,
        total: totals.total,
        status: 'CONFIRMED',
        createdAt,
        cancelledAt: null,
      };

      const snapshot = buildInventorySnapshot(
        show,
        showtimePk,
        cleanSession,
        now,
      );
      return { booking, seats: snapshot.seats };
    });
  }

  function hydrateBookingRow(row: {
    booking_ref: string;
    event_id: string;
    showtime_code: string;
    booking_type: BookingType;
    event_title: string;
    venue_name: string;
    auditorium_name: string;
    date_label: string;
    time_label: string;
    attendee_name: string;
    attendee_email: string;
    attendee_phone: string;
    delivery_method: DeliveryMethod;
    payment_summary: string;
    subtotal: number;
    service_fee: number;
    total: number;
    status: 'CONFIRMED' | 'CANCELLED';
    created_at: string;
    cancelled_at: string | null;
  }): BookingRecord {
    const seatRows = db
      .prepare(`
        SELECT bs.seat_id, s.row_label, s.seat_number, s.code, s.category, bs.price, bs.status AS seat_status
        FROM booking_seats bs
        JOIN seats s ON s.id = bs.seat_id
        WHERE bs.booking_ref = ?
        ORDER BY s.row_index ASC, s.seat_number ASC
      `)
      .all(row.booking_ref) as Array<{
      seat_id: string;
      row_label: string;
      seat_number: number;
      code: string;
      category: SeatCategory;
      price: number;
      seat_status: 'ACTIVE' | 'RELEASED';
    }>;

    return {
      bookingRef: row.booking_ref,
      eventId: row.event_id,
      showtimeId: row.showtime_code,
      bookingType: row.booking_type,
      eventTitle: row.event_title,
      venueName: row.venue_name,
      auditoriumName: row.auditorium_name,
      showtimeLabel: `${row.date_label} · ${row.time_label}`,
      attendeeName: row.attendee_name,
      attendeeEmail: row.attendee_email,
      attendeePhone: row.attendee_phone,
      deliveryMethod: row.delivery_method,
      paymentSummary: row.payment_summary,
      seats: seatRows.map((s) => ({
        id: s.seat_id,
        rowLabel: s.row_label,
        seatNumber: s.seat_number,
        code: s.code,
        category: s.category,
        price: s.price,
        seatStatus: s.seat_status,
      })),
      subtotal: row.subtotal,
      serviceFee: row.service_fee,
      total: row.total,
      status: row.status,
      createdAt: row.created_at,
      cancelledAt: row.cancelled_at,
    };
  }

  const bookingSelectBase = `
    SELECT b.booking_ref, b.session_id, b.attendee_name, b.attendee_email, b.attendee_phone,
           b.delivery_method, b.payment_summary, b.subtotal, b.service_fee,
           b.total, b.status, b.created_at, b.cancelled_at,
           st.showtime_code, st.date_label, st.time_label,
           sh.id AS event_id, sh.booking_type, sh.title AS event_title,
           v.name AS venue_name, h.name AS auditorium_name
    FROM bookings b
    JOIN showtimes st ON st.id = b.showtime_id
    JOIN shows sh ON sh.id = st.show_id
    JOIN venues v ON v.id = sh.venue_id
    JOIN halls h ON h.id = st.hall_id
  `;

  function listBookings(filters: {
    sessionId: string;
    email?: string;
  }): BookingRecord[] {
    const cleanSession = validateSessionId(filters.sessionId);
    const conditions = ['b.is_seed = 0', 'b.session_id = ?'];
    const params: string[] = [cleanSession];

    if (filters.email && filters.email.trim().length > 0) {
      conditions.push('LOWER(b.attendee_email) = LOWER(?)');
      params.push(filters.email.trim());
    }

    const sql = `${bookingSelectBase} WHERE ${conditions.join(' AND ')} ORDER BY b.created_at DESC`;
    const rows = db.prepare(sql).all(...params) as Array<
      Parameters<typeof hydrateBookingRow>[0]
    >;
    return rows.map(hydrateBookingRow);
  }

  function getBookingByRef(bookingRef: string, sessionId: string): BookingRecord {
    const cleanSession = validateSessionId(sessionId);
    const cleanRef = String(bookingRef || '').trim();
    if (!cleanRef) {
      throw new ValidationError('Booking reference is required.');
    }
    const row = db
      .prepare(`${bookingSelectBase} WHERE b.booking_ref = ? AND b.is_seed = 0`)
      .get(cleanRef) as
      | (Parameters<typeof hydrateBookingRow>[0] & { session_id: string })
      | undefined;

    if (!row) {
      throw new NotFoundError(`Booking reference ${cleanRef} was not found.`);
    }
    if (row.session_id !== cleanSession) {
      throw new ForbiddenError('This booking belongs to a different session.');
    }
    return hydrateBookingRow(row);
  }

  function cancelBooking(
    bookingRef: string,
    sessionId: string,
  ): { booking: BookingRecord } {
    const cleanSession = validateSessionId(sessionId);
    const cleanRef = String(bookingRef || '').trim();
    if (!cleanRef) {
      throw new ValidationError('Booking reference is required.');
    }

    return withTransaction(() => {
      const existing = db
        .prepare(
          'SELECT booking_ref, session_id, status FROM bookings WHERE booking_ref = ? AND is_seed = 0',
        )
        .get(cleanRef) as
        | {
            booking_ref: string;
            session_id: string;
            status: 'CONFIRMED' | 'CANCELLED';
          }
        | undefined;

      if (!existing) {
        throw new NotFoundError(`Booking reference ${cleanRef} was not found.`);
      }
      if (existing.session_id !== cleanSession) {
        throw new ForbiddenError(
          'Only the session that created this booking can cancel it.',
        );
      }
      if (existing.status === 'CANCELLED') {
        throw new BookingConflictError(
          `Booking ${cleanRef} has already been cancelled.`,
          [],
          'ALREADY_CANCELLED',
        );
      }

      const cancelledAt = new Date(nowFn()).toISOString();
      db.prepare(
        "UPDATE booking_seats SET status = 'RELEASED' WHERE booking_ref = ?",
      ).run(cleanRef);
      db.prepare(
        "UPDATE bookings SET status = 'CANCELLED', cancelled_at = ? WHERE booking_ref = ?",
      ).run(cancelledAt, cleanRef);

      return { booking: getBookingByRef(cleanRef, cleanSession) };
    });
  }

  return {
    db,
    holdDurationMs,
    listVenues,
    listShows,
    getShowtimeInventory,
    holdSeats,
    releaseHolds,
    confirmBooking,
    listBookings,
    getBookingByRef,
    cancelBooking,
    close: () => db.close(),
  };
}
