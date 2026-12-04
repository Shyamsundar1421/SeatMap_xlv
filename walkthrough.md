# Security Summary

**Reviewed Files**: 14 (`server.ts`, `server/db.ts`, `src/utils/api.ts`, `src/engine/seatRecommendation.ts`, `src/data/catalog.ts`, `src/App.tsx`, and all UI view components)
**Issues Resolved**: 5

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Cross-Session Booking Access | `server/db.ts` | 1507–1578 | Booking list, lookup by reference, and cancellation did not enforce caller `sessionId` ownership. | High | Fixed | Scoped `listBookings` strictly to `b.session_id = ?` and enforced `session_id === cleanSession` (`403 FORBIDDEN`) on `getBookingByRef` and `cancelBooking`. |
| Unauthenticated / Spoofed Session Formats | `server/db.ts` | 992–1003 | Arbitrary strings or overly short values could be used as `sessionId` headers/parameters. | Medium | Fixed | Added `validateSessionId` requiring 4–128 `[A-Za-z0-9_-]` characters on all inventory, hold, booking, and cancel paths. |
| Duplicate Submit / Replay Race | `server/db.ts` | 391–395, 1230–1252 | Retried checkout confirmations could fail with `409` or conflict during transient network retries. | Medium | Fixed | Added unique partial index `idx_bookings_idempotency` on `(session_id, idempotency_key)` and transactional replay response (`200`) returning the committed booking. |
| Booking Mutation Flooding | `server.ts` | 57–93, 238, 287, 312, 412 | Booking holds, releases, confirmations, and cancellations had no rate throttling. | Medium | Fixed | Added sliding-window `bookingMutationLimiter` returning `429 RATE_LIMITED` with `Retry-After` on hold/booking mutations. |
| Permissive Headers & Control Characters | `server.ts` / `server/db.ts` | 107–138 / 155–157 | Express `X-Powered-By` was enabled, CORS origins were unconfigured, and control characters in attendee inputs were unstripped. | Low | Fixed | Disabled `x-powered-by`, added `X-Content-Type-Options: nosniff` and `Referrer-Policy`, added `ALLOWED_ORIGIN` CORS allowlist, and stripped ASCII control characters on write. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Parameterized SQL Queries | `server/db.ts` | All dynamic runtime filters (`sessionId`, `email`, `bookingRef`, `showId`, `showtimeCode`, `seatIds`) use prepared `?` bound parameters with zero string interpolation. |
| Atomic Double-Booking Prevention | `server/db.ts` | Reservations wrap `BEGIN IMMEDIATE` transactions paired with SQLite partial unique index `idx_booking_seats_active_unique` on `(showtime_id, seat_id) WHERE status = 'ACTIVE'`. |
| Server-Authoritative Pricing | `server/db.ts` | `confirmBooking` reads seat prices from the database (`shows`/`seats`) and computes subtotal, 8% service fee, and total server-side, ignoring client price input. |
| Safe Rendering | `src/components/*.tsx` | React text bindings are used throughout; no raw HTML injection sinks (`dangerouslySetInnerHTML`, `innerHTML`) exist in the application. |
| Payment Privacy | `src/components/CheckoutView.tsx` | Full card digits and CVC remain in form memory only; only a masked last-4 label is sent in `paymentSummary`. |

### Explicit Scope Limitation
- SeatMap uses client-generated `sessionId` scoping stored in `localStorage` rather than password-based or OAuth login authentication. Any party who obtains another user's `sessionId` could query or cancel that session's bookings; full multi-tenant accounts would require signed HTTP-only cookies or OAuth verification.

---

## PoC Verification

### 1. Cross-Session Booking Read & Cancellation

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Session Ownership Check |
| Impact | High |
| Affected File | `server/db.ts:1527–1578` |
| Test Scenario | `GET /api/bookings/:bookingRef` and `POST /api/bookings/:bookingRef/cancel` with `X-Session-Id: intruder-sess` targeting a booking owned by `owner-sess` |

#### How It Was Fixed
`getBookingByRef` and `cancelBooking` now compare the database row's `session_id` against the caller's validated `sessionId` from `X-Session-Id` / query / body, throwing `ForbiddenError` (`403 FORBIDDEN`) on mismatch.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `intruder-sess` sends `GET /api/bookings/SM-...` with `X-Session-Id: intruder-sess` | `extractCallerSessionId` extracts `intruder-sess` (`server.ts:402`) |
| 2 | `getBookingByRef` runs `validateSessionId` and fetches booking row | Row found with `session_id = 'owner-sess'` (`server/db.ts:1533–1537`) |
| 3 | Ownership check evaluates `row.session_id !== cleanSession` | Throws `ForbiddenError` mapped to HTTP `403` (`server/db.ts:1542–1544`) |

#### Conclusion
**Fix Verified** — Cross-session reads and cancellations are blocked with HTTP `403 FORBIDDEN` (covered by integration test 15 in `tests/seatmap.test.ts`).

---

### 2. Rate Limiting on Booking Mutations

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unthrottled Booking Mutations |
| Impact | Medium |
| Affected File | `server.ts:57–93, 238` |
| Test Scenario | Sending repeated `POST /api/holds` requests above the configured per-window cap (`rateLimitMaxRequests: 2`) |

#### How It Was Fixed
Added a sliding-window per-session/IP limiter middleware (`bookingMutationLimiter`) on `POST /api/holds`, `DELETE /api/holds`, `POST /api/bookings`, and `POST /api/bookings/:bookingRef/cancel`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | 3rd `POST /api/holds` arrives within the active window for `rl-sess` | `bookingMutationLimiter` inspects timestamps in `buckets` (`server.ts:69`) |
| 2 | `existing.length >= maxRequests` evaluates true | Sets `Retry-After` header and responds `429 RATE_LIMITED` (`server.ts:70–78`) |

#### Conclusion
**Fix Verified** — Excessive booking hold and confirmation attempts are throttled with HTTP `429` and `Retry-After` (covered by integration test 17 in `tests/seatmap.test.ts`).
