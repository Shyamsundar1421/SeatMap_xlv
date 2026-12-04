import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createApp, type AppServerOptions } from '../server.ts';
import { BookingConflictError, createSeatMapDatabase } from '../server/db.ts';
import { ROWS_A_TO_J, SEATS_1_TO_16, SHOW_CATALOG } from '../src/data/catalog.ts';
import { recommendSeats } from '../src/engine/seatRecommendation.ts';
import type { SeatDefinition, SeatStatus } from '../src/types/seatmap.ts';

function makeBlankRow(
  rowLabel: string,
  rowIndex: number,
  aisleAfterSeats: number[] = [4, 12],
): SeatDefinition[] {
  const seats: SeatDefinition[] = [];
  const sortedAisles = [...aisleAfterSeats].sort((a, b) => a - b);
  const aisleSet = new Set(sortedAisles);
  for (let n = 1; n <= SEATS_1_TO_16; n++) {
    const inCenter =
      sortedAisles.length > 1
        ? n > sortedAisles[0] && n <= sortedAisles[sortedAisles.length - 1]
        : n >= 4 && n <= 13;
    seats.push({
      id: `test-${rowLabel}${n}`,
      rowLabel,
      rowIndex,
      seatNumber: n,
      code: `${rowLabel}${n}`,
      segmentIndex: sortedAisles.filter((a) => n > a).length,
      aisleLeft: aisleSet.has(n - 1),
      aisleRight: aisleSet.has(n),
      category: rowIndex >= 4 && rowIndex <= 6 && inCenter ? 'premium' : 'standard',
      price: rowIndex >= 4 && rowIndex <= 6 && inCenter ? 24 : 16,
      accessible: rowLabel === 'A' && (n === 1 || n === 2 || n === 15 || n === 16),
      defaultBooked: false,
      defaultBlocked: false,
    });
  }
  return seats;
}

function makeBlankGrid(aisleAfterSeats: number[] = [4, 12]): {
  seats: SeatDefinition[];
  inventory: Record<string, SeatStatus>;
} {
  const seats = ROWS_A_TO_J.flatMap((r, idx) => makeBlankRow(r, idx, aisleAfterSeats));
  const inventory: Record<string, SeatStatus> = {};
  for (const s of seats) inventory[s.id] = 'available';
  return { seats, inventory };
}

function startEphemeralServer(
  dbPath: string,
  options?: AppServerOptions,
) {
  const { app, db } = createApp(dbPath, options);
  const server = app.listen(0);
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    db,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          db.close();
          resolve();
        });
      }),
  };
}

test('1. One-seat request selects optimal center seat', () => {
  const { seats, inventory } = makeBlankGrid([4, 12]);
  const res = recommendSeats({
    seats,
    rows: ROWS_A_TO_J,
    seatsPerRow: 16,
    aisleAfterSeats: [4, 12],
    inventory,
    requestedCount: 1,
    categoryPreference: 'any',
    viewingPreference: 'center',
  });

  assert.ok(res.bestGroup);
  assert.equal(res.bestGroup.seats.length, 1);
  assert.equal(res.bestGroup.rowLabel, 'E');
  assert.ok([8, 9].includes(res.bestGroup.seatNumbers[0]));
});

test('2. Multiple adjacent seats (4) available in center', () => {
  const { seats, inventory } = makeBlankGrid([4, 12]);
  const res = recommendSeats({
    seats,
    rows: ROWS_A_TO_J,
    seatsPerRow: 16,
    aisleAfterSeats: [4, 12],
    inventory,
    requestedCount: 4,
    categoryPreference: 'any',
    viewingPreference: 'center',
  });

  assert.ok(res.bestGroup);
  assert.equal(res.bestGroup.isExactMatch, true);
  assert.equal(res.bestGroup.seats.length, 4);
  assert.deepEqual(res.bestGroup.seatNumbers, [7, 8, 9, 10]);
  assert.equal(res.bestGroup.totalPrice, 96);
});

test('3. Booked seat between seats is never bridged', () => {
  const { seats, inventory } = makeBlankGrid([4, 12]);
  for (const s of seats) {
    if (s.rowLabel !== 'E') inventory[s.id] = 'booked';
  }
  inventory['test-E8'] = 'booked';

  const res = recommendSeats({
    seats,
    rows: ROWS_A_TO_J,
    seatsPerRow: 16,
    aisleAfterSeats: [4, 12],
    inventory,
    requestedCount: 4,
    categoryPreference: 'any',
    viewingPreference: 'center',
  });

  assert.ok(res.bestGroup);
  assert.deepEqual(res.bestGroup.seatNumbers, [9, 10, 11, 12]);
  assert.equal(res.bestGroup.seats.some((s) => s.seatNumber === 8), false);
});

test('4. Aisle gaps are never crossed', () => {
  const { seats, inventory } = makeBlankGrid([4, 12]);
  for (const s of seats) inventory[s.id] = 'booked';
  inventory['test-E3'] = 'available';
  inventory['test-E4'] = 'available';
  inventory['test-E5'] = 'available';
  inventory['test-E6'] = 'available';

  const res = recommendSeats({
    seats,
    rows: ROWS_A_TO_J,
    seatsPerRow: 16,
    aisleAfterSeats: [4, 12],
    inventory,
    requestedCount: 4,
    categoryPreference: 'any',
    viewingPreference: 'center',
  });

  assert.equal(res.bestGroup, null);
  assert.ok(res.splitSuggestion);
  assert.equal(res.splitSuggestion.groups.length, 2);
});

test('5. No adjacent group available returns null bestGroup without reducing requestedCount', () => {
  const { seats, inventory } = makeBlankGrid([4, 12]);
  for (const s of seats) inventory[s.id] = 'booked';
  inventory['test-E5'] = 'available';
  inventory['test-E7'] = 'available';
  inventory['test-E9'] = 'available';

  const res = recommendSeats({
    seats,
    rows: ROWS_A_TO_J,
    seatsPerRow: 16,
    aisleAfterSeats: [4, 12],
    inventory,
    requestedCount: 3,
    categoryPreference: 'any',
    viewingPreference: 'center',
  });

  assert.equal(res.requestedCount, 3);
  assert.equal(res.bestGroup, null);
  assert.ok(res.splitSuggestion);
  assert.equal(res.splitSuggestion.totalSeats, 3);
});

test('6. Full center row skips cleanly to next best available row', () => {
  const { seats, inventory } = makeBlankGrid([4, 12]);
  for (const s of seats) {
    if (s.rowLabel === 'E') inventory[s.id] = 'booked';
  }

  const res = recommendSeats({
    seats,
    rows: ROWS_A_TO_J,
    seatsPerRow: 16,
    aisleAfterSeats: [4, 12],
    inventory,
    requestedCount: 4,
    categoryPreference: 'any',
    viewingPreference: 'center',
  });

  assert.ok(res.bestGroup);
  assert.notEqual(res.bestGroup.rowLabel, 'E');
  assert.ok(['D', 'F'].includes(res.bestGroup.rowLabel));
});

test('7. Different quantities (2, 3, 5, 8) and invalid quantities handled accurately', () => {
  const { seats, inventory } = makeBlankGrid([4, 12]);

  for (const qty of [2, 3, 5, 8]) {
    const res = recommendSeats({
      seats,
      rows: ROWS_A_TO_J,
      seatsPerRow: 16,
      aisleAfterSeats: [4, 12],
      inventory,
      requestedCount: qty,
      categoryPreference: 'any',
      viewingPreference: 'center',
    });
    assert.ok(res.bestGroup);
    assert.equal(res.bestGroup.seats.length, qty);
  }

  for (const badQty of [0, -2, 2.5, 9, Number.NaN]) {
    const res = recommendSeats({
      seats,
      rows: ROWS_A_TO_J,
      seatsPerRow: 16,
      aisleAfterSeats: [4, 12],
      inventory,
      requestedCount: badQty,
      categoryPreference: 'any',
      viewingPreference: 'center',
    });
    assert.equal(res.isInvalidQuantity, true);
    assert.equal(res.bestGroup, null);
    assert.deepEqual(res.alternatives, []);
  }
});

test('8. Viewing preferences, category filtering, and non-overlapping alternatives', () => {
  const { seats, inventory } = makeBlankGrid([4, 12]);

  const frontRes = recommendSeats({
    seats,
    rows: ROWS_A_TO_J,
    seatsPerRow: 16,
    aisleAfterSeats: [4, 12],
    inventory,
    requestedCount: 2,
    categoryPreference: 'standard',
    viewingPreference: 'front',
  });
  assert.ok(frontRes.bestGroup);
  assert.ok(['A', 'B', 'C'].includes(frontRes.bestGroup.rowLabel));

  const accRes = recommendSeats({
    seats,
    rows: ROWS_A_TO_J,
    seatsPerRow: 16,
    aisleAfterSeats: [4, 12],
    inventory,
    requestedCount: 2,
    categoryPreference: 'accessible',
    viewingPreference: 'center',
  });
  assert.ok(accRes.bestGroup);
  assert.equal(accRes.bestGroup.seats.every((s) => s.accessible), true);

  const altRes = recommendSeats({
    seats,
    rows: ROWS_A_TO_J,
    seatsPerRow: 16,
    aisleAfterSeats: [4, 12],
    inventory,
    requestedCount: 4,
    categoryPreference: 'any',
    viewingPreference: 'center',
  });
  assert.ok(altRes.bestGroup);
  const bestIds = new Set(altRes.bestGroup.seats.map((s) => s.id));
  for (const alt of altRes.alternatives) {
    assert.ok(alt.score <= altRes.bestGroup.score);
    assert.equal(alt.seats.some((s) => bestIds.has(s.id)), false);
  }
});

test('9. Successful booking lifecycle & normalized catalog endpoints', async () => {
  const srv = startEphemeralServer(':memory:');
  try {
    const venuesRes = await fetch(`${srv.baseUrl}/api/venues`);
    assert.equal(venuesRes.status, 200);
    const venuesData = await venuesRes.json();
    assert.equal(venuesData.venues.length, 6);

    const showsRes = await fetch(`${srv.baseUrl}/api/shows?bookingType=cinema`);
    assert.equal(showsRes.status, 200);
    const showsData = await showsRes.json();
    assert.equal(showsData.shows.length, 2);

    const show = SHOW_CATALOG[0];
    const showtimeId = show.showtimes[0].id;
    const seatA = `${show.id}-C5`;
    const seatB = `${show.id}-C6`;

    // Confirming without holding first must be rejected cleanly (410 HOLD_REQUIRED)
    const noHoldRes = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'sess-lifecycle',
        seatIds: [seatA, seatB],
        attendeeName: 'Morgan Lee',
        attendeeEmail: 'morgan@example.com',
        deliveryMethod: 'mobile_qr',
      }),
    });
    assert.equal(noHoldRes.status, 410);
    const noHoldJson = await noHoldRes.json();
    assert.equal(noHoldJson.code, 'HOLD_REQUIRED');

    // Step 1: Hold seats
    const holdRes = await fetch(`${srv.baseUrl}/api/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'sess-lifecycle',
        seatIds: [seatA, seatB],
      }),
    });
    assert.equal(holdRes.status, 200);
    const holdJson = await holdRes.json();
    assert.ok(holdJson.expiresAt > Date.now());

    // Step 2: Confirm booking atomically
    const bookRes = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'sess-lifecycle',
        seatIds: [seatA, seatB],
        attendeeName: 'Morgan Lee',
        attendeeEmail: 'morgan@example.com',
        deliveryMethod: 'mobile_qr',
      }),
    });
    assert.equal(bookRes.status, 201);
    const bookJson = await bookRes.json();
    assert.equal(bookJson.booking.status, 'CONFIRMED');
    assert.equal(bookJson.booking.seats.length, 2);

    // Step 3: Retrieve booking by ref (with matching session ownership header)
    const detailRes = await fetch(
      `${srv.baseUrl}/api/bookings/${encodeURIComponent(bookJson.booking.bookingRef)}`,
      { headers: { 'X-Session-Id': 'sess-lifecycle' } },
    );
    assert.equal(detailRes.status, 200);
    const detailJson = await detailRes.json();
    assert.equal(detailJson.booking.bookingRef, bookJson.booking.bookingRef);

    // Step 4: Verify inventory marks both seats as booked
    const invRes = await fetch(
      `${srv.baseUrl}/api/showtimes/${show.id}/${showtimeId}/seats?sessionId=other-viewer`,
    );
    const invJson = await invRes.json();
    const sA = invJson.seats.find((s: { id: string }) => s.id === seatA);
    assert.equal(sA.status, 'booked');
  } finally {
    await srv.close();
  }
});

test('10. Simultaneous attempts & duplicate booking prevention', async () => {
  const srv = startEphemeralServer(':memory:');
  try {
    const show = SHOW_CATALOG[0];
    const showtimeId = show.showtimes[0].id;
    const targetSeat = `${show.id}-B6`;

    // A: Two different sessions simultaneously try to hold the same seat
    const [hold1, hold2] = await Promise.all([
      fetch(`${srv.baseUrl}/api/holds`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: show.id,
          showtimeId,
          sessionId: 'user-alpha',
          seatIds: [targetSeat],
        }),
      }),
      fetch(`${srv.baseUrl}/api/holds`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: show.id,
          showtimeId,
          sessionId: 'user-beta',
          seatIds: [targetSeat],
        }),
      }),
    ]);

    const holdStatuses = [hold1.status, hold2.status].sort();
    assert.deepEqual(holdStatuses, [200, 409]);
    const winnerSession = hold1.status === 200 ? 'user-alpha' : 'user-beta';
    const loserSession = winnerSession === 'user-alpha' ? 'user-beta' : 'user-alpha';

    // B: Loser cannot confirm someone else's held seat
    const hijackRes = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: loserSession,
        seatIds: [targetSeat],
        attendeeName: 'Hijacker',
        attendeeEmail: 'hijack@example.com',
        deliveryMethod: 'mobile_qr',
      }),
    });
    assert.equal(hijackRes.status, 409);

    // C: Double-submit race on the winning session -> exactly ONE succeeds (201) and one gets 409
    const [conf1, conf2] = await Promise.all([
      fetch(`${srv.baseUrl}/api/bookings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: show.id,
          showtimeId,
          sessionId: winnerSession,
          seatIds: [targetSeat],
          attendeeName: 'Winner',
          attendeeEmail: 'winner@example.com',
          deliveryMethod: 'mobile_qr',
        }),
      }),
      fetch(`${srv.baseUrl}/api/bookings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: show.id,
          showtimeId,
          sessionId: winnerSession,
          seatIds: [targetSeat],
          attendeeName: 'Winner',
          attendeeEmail: 'winner@example.com',
          deliveryMethod: 'mobile_qr',
        }),
      }),
    ]);
    assert.deepEqual([conf1.status, conf2.status].sort(), [201, 409]);

    // D: Duplicate seat booking after confirmation returns 409
    assert.throws(
      () =>
        srv.db.holdSeats({
          eventId: show.id,
          showtimeId,
          sessionId: 'third-user',
          seatIds: [targetSeat],
        }),
      (err: unknown) => err instanceof BookingConflictError,
    );
  } finally {
    await srv.close();
  }
});

test('11. Hold expiration frees seats and rejects expired confirmation with 410', async () => {
  let fakeNow = 1_700_000_000_000;
  const srv = startEphemeralServer(':memory:', {
    holdDurationMs: 5000,
    now: () => fakeNow,
  });

  try {
    const show = SHOW_CATALOG[0];
    const showtimeId = show.showtimes[0].id;
    const seatId = `${show.id}-B8`;

    const holdA = await fetch(`${srv.baseUrl}/api/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'session-A',
        seatIds: [seatId],
      }),
    });
    assert.equal(holdA.status, 200);

    // Before expiry, Session B gets 409
    const blockedB = await fetch(`${srv.baseUrl}/api/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'session-B',
        seatIds: [seatId],
      }),
    });
    assert.equal(blockedB.status, 409);

    // Advance clock past hold expiration
    fakeNow += 6000;

    // Session A tries to confirm expired hold -> 410 HOLD_EXPIRED
    const expiredConfirm = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'session-A',
        seatIds: [seatId],
        attendeeName: 'Late User',
        attendeeEmail: 'late@example.com',
        deliveryMethod: 'mobile_qr',
      }),
    });
    assert.equal(expiredConfirm.status, 410);
    const expiredJson = await expiredConfirm.json();
    assert.equal(expiredJson.code, 'HOLD_EXPIRED');

    // Now Session B can hold and confirm that same seat
    const holdB = await fetch(`${srv.baseUrl}/api/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'session-B',
        seatIds: [seatId],
      }),
    });
    assert.equal(holdB.status, 200);

    const confirmB = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'session-B',
        seatIds: [seatId],
        attendeeName: 'Prompt User',
        attendeeEmail: 'prompt@example.com',
        deliveryMethod: 'will_call',
      }),
    });
    assert.equal(confirmB.status, 201);
  } finally {
    await srv.close();
  }
});

test('12. Cancellation releases seats for re-booking while preserving history', async () => {
  const srv = startEphemeralServer(':memory:');
  try {
    const show = SHOW_CATALOG[0];
    const showtimeId = show.showtimes[0].id;
    const seatId = `${show.id}-C4`;

    await fetch(`${srv.baseUrl}/api/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'canceller-1',
        seatIds: [seatId],
      }),
    });
    const bookRes = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'canceller-1',
        seatIds: [seatId],
        attendeeName: 'Jordan Taylor',
        attendeeEmail: 'jordan@example.com',
        deliveryMethod: 'mobile_qr',
      }),
    });
    const { booking } = await bookRes.json();

    // Cancel booking
    const cancelRes = await fetch(
      `${srv.baseUrl}/api/bookings/${encodeURIComponent(booking.bookingRef)}/cancel`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Session-Id': 'canceller-1',
        },
        body: JSON.stringify({ sessionId: 'canceller-1' }),
      },
    );
    assert.equal(cancelRes.status, 200);
    const cancelJson = await cancelRes.json();
    assert.equal(cancelJson.booking.status, 'CANCELLED');
    assert.equal(cancelJson.booking.seats[0].seatStatus, 'RELEASED');

    // Second cancel returns 409 ALREADY_CANCELLED
    const cancelAgain = await fetch(
      `${srv.baseUrl}/api/bookings/${encodeURIComponent(booking.bookingRef)}/cancel`,
      {
        method: 'POST',
        headers: { 'X-Session-Id': 'canceller-1' },
      },
    );
    assert.equal(cancelAgain.status, 409);

    // Another customer can now hold & book the released seat
    const rehold = await fetch(`${srv.baseUrl}/api/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'new-customer',
        seatIds: [seatId],
      }),
    });
    assert.equal(rehold.status, 200);

    const rebook = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'new-customer',
        seatIds: [seatId],
        attendeeName: 'Samira Chen',
        attendeeEmail: 'samira@example.com',
        deliveryMethod: 'mobile_qr',
      }),
    });
    assert.equal(rebook.status, 201);
  } finally {
    await srv.close();
  }
});

test('13. Persistence across full server/database restart', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'seatmap-restart-'));
  const dbFile = path.join(tmpDir, 'seatmap-test.db');

  try {
    const show = SHOW_CATALOG[1];
    const showtimeId = show.showtimes[0].id;
    const seatId = `${show.id}-B10`;
    let createdRef = '';

    // Server Instance 1: hold and confirm booking
    const srv1 = startEphemeralServer(dbFile);
    try {
      await fetch(`${srv1.baseUrl}/api/holds`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: show.id,
          showtimeId,
          sessionId: 'persist-sess',
          seatIds: [seatId],
        }),
      });
      const res = await fetch(`${srv1.baseUrl}/api/bookings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: show.id,
          showtimeId,
          sessionId: 'persist-sess',
          seatIds: [seatId],
          attendeeName: 'Persist User',
          attendeeEmail: 'persist@example.com',
          deliveryMethod: 'mobile_qr',
        }),
      });
      assert.equal(res.status, 201);
      const json = await res.json();
      createdRef = json.booking.bookingRef;
    } finally {
      await srv1.close();
    }

    // Server Instance 2 (cold restart on same SQLite file)
    const srv2 = startEphemeralServer(dbFile);
    try {
      const getBooking = await fetch(
        `${srv2.baseUrl}/api/bookings/${encodeURIComponent(createdRef)}`,
        { headers: { 'X-Session-Id': 'persist-sess' } },
      );
      assert.equal(getBooking.status, 200);
      const bookingData = await getBooking.json();
      assert.equal(bookingData.booking.status, 'CONFIRMED');
      assert.equal(bookingData.booking.seats[0].id, seatId);

      const invRes = await fetch(
        `${srv2.baseUrl}/api/showtimes/${show.id}/${showtimeId}/seats?sessionId=viewer-after-restart`,
      );
      const invJson = await invRes.json();
      const seatObj = invJson.seats.find((s: { id: string }) => s.id === seatId);
      assert.equal(seatObj.status, 'booked');
    } finally {
      await srv2.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('14. API error handling for invalid show IDs, seat IDs, quantities, and malformed JSON', async () => {
  const srv = startEphemeralServer(':memory:');
  try {
    const missingShow = await fetch(
      `${srv.baseUrl}/api/showtimes/nonexistent-show/fri-1915/seats`,
    );
    assert.equal(missingShow.status, 404);

    const missingShowtime = await fetch(
      `${srv.baseUrl}/api/showtimes/${SHOW_CATALOG[0].id}/bad-time/seats`,
    );
    assert.equal(missingShowtime.status, 404);

    const badSeat = await fetch(`${srv.baseUrl}/api/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: SHOW_CATALOG[0].id,
        showtimeId: SHOW_CATALOG[0].showtimes[0].id,
        sessionId: 'sess-valid',
        seatIds: ['DOES-NOT-EXIST-Z99'],
      }),
    });
    assert.equal(badSeat.status, 400);

    const tooManySeats = await fetch(`${srv.baseUrl}/api/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventId: SHOW_CATALOG[0].id,
        showtimeId: SHOW_CATALOG[0].showtimes[0].id,
        sessionId: 'sess-valid',
        seatIds: Array.from({ length: 9 }, (_, i) => `${SHOW_CATALOG[0].id}-A${i + 1}`),
      }),
    });
    assert.equal(tooManySeats.status, 400);

    const badJson = await fetch(`${srv.baseUrl}/api/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid json',
    });
    assert.equal(badJson.status, 400);
    const badJsonBody = await badJson.json();
    assert.equal(badJsonBody.code, 'VALIDATION_ERROR');

    const missingBooking = await fetch(`${srv.baseUrl}/api/bookings/SM-MISSING`, {
      headers: { 'X-Session-Id': 'sess-valid' },
    });
    assert.equal(missingBooking.status, 404);

    // Ensure direct DB creation helper remains cleanly testable
    const memDb = createSeatMapDatabase(':memory:');
    assert.equal(memDb.listVenues().length, 6);
    memDb.close();
  } finally {
    await srv.close();
  }
});

test('15. Session ownership authorization blocks cross-session read/cancel with 403', async () => {
  const srv = startEphemeralServer(':memory:');
  try {
    const show = SHOW_CATALOG[0];
    const showtimeId = show.showtimes[0].id;
    const seatId = `${show.id}-D3`;

    await fetch(`${srv.baseUrl}/api/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Session-Id': 'owner-sess' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'owner-sess',
        seatIds: [seatId],
      }),
    });

    const createdRes = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Session-Id': 'owner-sess' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'owner-sess',
        seatIds: [seatId],
        attendeeName: 'Owner User',
        attendeeEmail: 'owner@example.com',
        deliveryMethod: 'mobile_qr',
      }),
    });
    assert.equal(createdRes.status, 201);
    const { booking } = await createdRes.json();

    // Missing session on list -> 400 VALIDATION_ERROR
    const unauthList = await fetch(`${srv.baseUrl}/api/bookings`);
    assert.equal(unauthList.status, 400);

    // Other session sees empty list of bookings
    const otherListRes = await fetch(`${srv.baseUrl}/api/bookings`, {
      headers: { 'X-Session-Id': 'intruder-sess' },
    });
    assert.equal(otherListRes.status, 200);
    const otherListJson = await otherListRes.json();
    assert.equal(otherListJson.bookings.length, 0);

    // Other session attempting GET by ref -> 403 FORBIDDEN
    const crossRead = await fetch(
      `${srv.baseUrl}/api/bookings/${encodeURIComponent(booking.bookingRef)}`,
      { headers: { 'X-Session-Id': 'intruder-sess' } },
    );
    assert.equal(crossRead.status, 403);
    const crossReadJson = await crossRead.json();
    assert.equal(crossReadJson.code, 'FORBIDDEN');

    // Other session attempting CANCEL -> 403 FORBIDDEN
    const crossCancel = await fetch(
      `${srv.baseUrl}/api/bookings/${encodeURIComponent(booking.bookingRef)}/cancel`,
      {
        method: 'POST',
        headers: { 'X-Session-Id': 'intruder-sess' },
      },
    );
    assert.equal(crossCancel.status, 403);
    const crossCancelJson = await crossCancel.json();
    assert.equal(crossCancelJson.code, 'FORBIDDEN');
  } finally {
    await srv.close();
  }
});

test('16. Idempotency-Key replays confirmed booking cleanly without duplication', async () => {
  const srv = startEphemeralServer(':memory:');
  try {
    const show = SHOW_CATALOG[0];
    const showtimeId = show.showtimes[0].id;
    const seatId = `${show.id}-D4`;

    await fetch(`${srv.baseUrl}/api/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Session-Id': 'idem-sess' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'idem-sess',
        seatIds: [seatId],
      }),
    });

    const payload = {
      eventId: show.id,
      showtimeId,
      sessionId: 'idem-sess',
      seatIds: [seatId],
      attendeeName: 'Retry User',
      attendeeEmail: 'retry@example.com',
      deliveryMethod: 'mobile_qr',
    };

    const first = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Session-Id': 'idem-sess',
        'Idempotency-Key': 'idem-key-123456',
      },
      body: JSON.stringify(payload),
    });
    assert.equal(first.status, 201);
    const firstJson = await first.json();
    assert.equal(firstJson.replayed, false);

    // Retry with same Idempotency-Key returns 200 and same bookingRef
    const second = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Session-Id': 'idem-sess',
        'Idempotency-Key': 'idem-key-123456',
      },
      body: JSON.stringify(payload),
    });
    assert.equal(second.status, 200);
    const secondJson = await second.json();
    assert.equal(secondJson.replayed, true);
    assert.equal(secondJson.booking.bookingRef, firstJson.booking.bookingRef);
  } finally {
    await srv.close();
  }
});

test('17. Rate limiting returns 429 and security/CORS headers follow allowlist', async () => {
  const srv = startEphemeralServer(':memory:', {
    rateLimitMaxRequests: 2,
    rateLimitWindowMs: 60_000,
    allowedOrigins: ['https://trusted.example.com'],
  });
  try {
    const show = SHOW_CATALOG[0];
    const showtimeId = show.showtimes[0].id;

    // Security & CORS allowlist checks
    const allowedRes = await fetch(`${srv.baseUrl}/api/catalog`, {
      headers: { Origin: 'https://trusted.example.com' },
    });
    assert.equal(allowedRes.status, 200);
    assert.equal(allowedRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(allowedRes.headers.get('x-powered-by'), null);
    assert.equal(
      allowedRes.headers.get('access-control-allow-origin'),
      'https://trusted.example.com',
    );

    const blockedRes = await fetch(`${srv.baseUrl}/api/catalog`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    assert.equal(blockedRes.headers.get('access-control-allow-origin'), null);

    // Rate limit enforcement on 3rd mutation in same window
    const makeHold = (seatCode: string) =>
      fetch(`${srv.baseUrl}/api/holds`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Session-Id': 'rl-sess' },
        body: JSON.stringify({
          eventId: show.id,
          showtimeId,
          sessionId: 'rl-sess',
          seatIds: [`${show.id}-${seatCode}`],
        }),
      });

    assert.equal((await makeHold('A3')).status, 200);
    assert.equal((await makeHold('A4')).status, 200);
    const limited = await makeHold('A5');
    assert.equal(limited.status, 429);
    assert.ok(limited.headers.get('retry-after'));
    const limitedBody = await limited.json();
    assert.equal(limitedBody.code, 'RATE_LIMITED');
  } finally {
    await srv.close();
  }
});

test('18. Reliability edge cases: control-char sanitization, blocked seats, and catalog metadata', async () => {
  const srv = startEphemeralServer(':memory:');
  try {
    const catalogRes = await fetch(`${srv.baseUrl}/api/catalog`);
    assert.equal(catalogRes.status, 200);
    const catalogJson = await catalogRes.json();
    assert.equal(catalogJson.shows.length, 6);
    for (const s of catalogJson.shows) {
      assert.ok(typeof s.posterUrl === 'string' && s.posterUrl.startsWith('/src/assets/images/'));
      assert.ok(typeof s.genre === 'string' && s.genre.length > 0);
      assert.ok(typeof s.rating === 'string' && s.rating.length > 0);
      assert.ok(Array.isArray(s.amenities) && s.amenities.length > 0);
    }

    const show = SHOW_CATALOG[0];
    const showtimeId = show.showtimes[0].id;
    const blockedSeat = show.seats.find((s) => s.defaultBlocked);
    assert.ok(blockedSeat);

    const holdBlocked = await fetch(`${srv.baseUrl}/api/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Session-Id': 'edge-sess' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'edge-sess',
        seatIds: [blockedSeat.id],
      }),
    });
    assert.equal(holdBlocked.status, 409);

    // Control characters in attendeeName are stripped safely
    const openSeat = `${show.id}-C8`;
    await fetch(`${srv.baseUrl}/api/holds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Session-Id': 'edge-sess' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'edge-sess',
        seatIds: [openSeat],
      }),
    });

    const bookClean = await fetch(`${srv.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Session-Id': 'edge-sess' },
      body: JSON.stringify({
        eventId: show.id,
        showtimeId,
        sessionId: 'edge-sess',
        seatIds: [openSeat],
        attendeeName: 'Alex\u0000\u0007 Rivera',
        attendeeEmail: 'alex@example.com',
        deliveryMethod: 'mobile_qr',
      }),
    });
    assert.equal(bookClean.status, 201);
    const cleanJson = await bookClean.json();
    assert.equal(cleanJson.booking.attendeeName, 'Alex Rivera');
  } finally {
    await srv.close();
  }
});
