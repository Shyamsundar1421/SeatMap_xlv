import type {
  AccountProfile,
  ApiErrorCode,
  AppView,
  BookingRecord,
  DeliveryMethod,
  SeatWithStatus,
  VenueShow,
  VenueSummary,
} from '../types/seatmap';

const PROFILE_STORAGE_KEY = 'seatmap_account_profile_v1';
const NAV_STATE_STORAGE_KEY = 'seatmap_nav_state_v1';
const REQUEST_TIMEOUT_MS = 10_000;

export function createSessionId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `sess_${Date.now().toString(36)}_${rand}`;
}

export function createIdempotencyKey(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `idem_${Date.now().toString(36)}_${rand}`;
}

export function loadAccountProfile(): AccountProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AccountProfile>;
      if (parsed && typeof parsed.sessionId === 'string' && parsed.sessionId.length >= 4) {
        return {
          sessionId: parsed.sessionId,
          name: typeof parsed.name === 'string' ? parsed.name : 'Alex Rivera',
          email: typeof parsed.email === 'string' ? parsed.email : 'alex.rivera@example.com',
          phone: typeof parsed.phone === 'string' ? parsed.phone : '',
        };
      }
    }
  } catch {
    // Ignore storage read errors
  }

  const created: AccountProfile = {
    sessionId: createSessionId(),
    name: 'Alex Rivera',
    email: 'alex.rivera@example.com',
    phone: '',
  };
  saveAccountProfile(created);
  return created;
}

export function saveAccountProfile(profile: AccountProfile): void {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage write errors
  }
}

export interface PersistedNavState {
  view: AppView;
  showId: string;
  showtimeId: string;
  seatCount: number;
  selectedCity: string;
}

export function loadPersistedNavState(): Partial<PersistedNavState> {
  try {
    const raw = sessionStorage.getItem(NAV_STATE_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Partial<PersistedNavState>;
  } catch {
    return {};
  }
}

export function savePersistedNavState(state: PersistedNavState): void {
  try {
    sessionStorage.setItem(NAV_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage write errors
  }
}

export class ApiConflictError extends Error {
  status: number;
  code: ApiErrorCode;
  conflictingSeatIds: string[];
  seats: SeatWithStatus[];
  sessionHoldExpiresAt: number | null;
  serverTimeMs?: number;
  constructor(params: {
    message: string;
    status: number;
    code?: ApiErrorCode;
    conflictingSeatIds?: string[];
    seats?: SeatWithStatus[];
    sessionHoldExpiresAt?: number | null;
    serverTimeMs?: number;
  }) {
    super(params.message);
    this.name = 'ApiConflictError';
    this.status = params.status;
    this.code = params.code ?? 'SEAT_UNAVAILABLE';
    this.conflictingSeatIds = params.conflictingSeatIds ?? [];
    this.seats = params.seats ?? [];
    this.sessionHoldExpiresAt = params.sessionHoldExpiresAt ?? null;
    this.serverTimeMs = params.serverTimeMs;
  }
}

export interface CatalogResponse {
  venues: VenueSummary[];
  shows: VenueShow[];
  holdDurationMs: number;
}

export interface ShowtimeInventoryResponse {
  eventId: string;
  showtimeId: string;
  holdDurationMs: number;
  serverTimeMs: number;
  sessionHoldExpiresAt: number | null;
  counts: {
    available: number;
    selected: number;
    held: number;
    booked: number;
    blocked: number;
  };
  seats: SeatWithStatus[];
}

async function fetchWithTimeout(
  url: string,
  init?: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Request timed out. Please check your connection and try again.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function fetchCatalogFromServer(): Promise<CatalogResponse> {
  const res = await fetchWithTimeout('/api/catalog');
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : 'Unable to load venue and show catalog.',
    );
  }
  return data as unknown as CatalogResponse;
}

export async function fetchShowtimeInventory(
  eventId: string,
  showtimeId: string,
  sessionId: string,
): Promise<ShowtimeInventoryResponse> {
  const params = new URLSearchParams({ sessionId });
  const res = await fetchWithTimeout(
    `/api/showtimes/${encodeURIComponent(eventId)}/${encodeURIComponent(showtimeId)}/seats?${params.toString()}`,
    { headers: { 'X-Session-Id': sessionId } },
  );
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : 'Failed to load seat inventory.',
    );
  }
  return data as unknown as ShowtimeInventoryResponse;
}

export async function holdSeatsOnServer(params: {
  eventId: string;
  showtimeId: string;
  sessionId: string;
  seatIds: string[];
}): Promise<{
  expiresAt: number | null;
  holdDurationMs: number;
  serverTimeMs: number;
  seats: SeatWithStatus[];
}> {
  const res = await fetchWithTimeout('/api/holds', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Session-Id': params.sessionId,
    },
    body: JSON.stringify(params),
  });
  const data = await parseJsonSafe(res);
  if (res.status === 409) {
    throw new ApiConflictError({
      message:
        typeof data.error === 'string'
          ? data.error
          : 'Selected seats are no longer available.',
      status: res.status,
      code: data.code as ApiErrorCode | undefined,
      conflictingSeatIds: (data.conflictingSeatIds as string[]) || [],
      seats: (data.seats as SeatWithStatus[]) || [],
      sessionHoldExpiresAt: (data.sessionHoldExpiresAt as number | null) ?? null,
      serverTimeMs: typeof data.serverTimeMs === 'number' ? data.serverTimeMs : undefined,
    });
  }
  if (!res.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : 'Unable to hold selected seats.',
    );
  }
  return data as unknown as {
    expiresAt: number | null;
    holdDurationMs: number;
    serverTimeMs: number;
    seats: SeatWithStatus[];
  };
}

export async function releaseHoldsOnServer(params: {
  eventId: string;
  showtimeId: string;
  sessionId: string;
}): Promise<{ seats: SeatWithStatus[]; serverTimeMs: number }> {
  const res = await fetchWithTimeout('/api/holds', {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      'X-Session-Id': params.sessionId,
    },
    body: JSON.stringify(params),
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : 'Unable to release holds.',
    );
  }
  return data as unknown as { seats: SeatWithStatus[]; serverTimeMs: number };
}

export async function confirmBookingOnServer(params: {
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
}): Promise<{ booking: BookingRecord; seats: SeatWithStatus[]; replayed?: boolean }> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Session-Id': params.sessionId,
  };
  if (params.idempotencyKey) {
    headers['Idempotency-Key'] = params.idempotencyKey;
  }

  const res = await fetchWithTimeout('/api/bookings', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = await parseJsonSafe(res);
  if (res.status === 409 || res.status === 410) {
    throw new ApiConflictError({
      message:
        typeof data.error === 'string'
          ? data.error
          : 'One or more seats could not be confirmed.',
      status: res.status,
      code: data.code as ApiErrorCode | undefined,
      conflictingSeatIds: (data.conflictingSeatIds as string[]) || [],
      seats: (data.seats as SeatWithStatus[]) || [],
      sessionHoldExpiresAt: (data.sessionHoldExpiresAt as number | null) ?? null,
      serverTimeMs: typeof data.serverTimeMs === 'number' ? data.serverTimeMs : undefined,
    });
  }
  if (!res.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : 'Unable to complete booking.',
    );
  }
  return data as unknown as {
    booking: BookingRecord;
    seats: SeatWithStatus[];
    replayed?: boolean;
  };
}

export async function fetchBookingsFromServer(
  sessionId: string,
): Promise<BookingRecord[]> {
  const params = new URLSearchParams({ sessionId });
  const res = await fetchWithTimeout(`/api/bookings?${params.toString()}`, {
    headers: { 'X-Session-Id': sessionId },
  });
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : 'Unable to load bookings.',
    );
  }
  return (data.bookings as BookingRecord[]) || [];
}

export async function cancelBookingOnServer(
  bookingRef: string,
  sessionId: string,
): Promise<{ booking: BookingRecord }> {
  const res = await fetchWithTimeout(
    `/api/bookings/${encodeURIComponent(bookingRef)}/cancel`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Session-Id': sessionId,
      },
      body: JSON.stringify({ sessionId }),
    },
  );
  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : 'Unable to cancel booking.',
    );
  }
  return data as unknown as { booking: BookingRecord };
}
