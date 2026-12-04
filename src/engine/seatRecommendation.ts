import type {
  RecommendationResult,
  SeatCategory,
  SeatDefinition,
  SeatGroupRecommendation,
  SeatStatus,
  SplitSuggestion,
  ViewingPreference,
} from '../types/seatmap';

export interface RecommendationInput {
  seats: SeatDefinition[];
  rows: string[];
  seatsPerRow: number;
  aisleAfterSeats: number[];
  inventory: Record<string, SeatStatus>;
  requestedCount: number;
  categoryPreference: SeatCategory | 'any';
  viewingPreference: ViewingPreference;
}

/**
 * Splits a row (1..seatsPerRow) into discrete contiguous segments separated by aisles.
 * Example: seatsPerRow=16, aisleAfterSeats=[4, 12] -> [[1..4], [5..12], [13..16]].
 */
export function getRowSegments(
  seatsPerRow: number,
  aisleAfterSeats: number[],
): Array<{ start: number; end: number }> {
  const sortedBreaks = [...new Set(aisleAfterSeats)]
    .filter((n) => n >= 1 && n < seatsPerRow)
    .sort((a, b) => a - b);

  const segments: Array<{ start: number; end: number }> = [];
  let cursor = 1;
  for (const brk of sortedBreaks) {
    segments.push({ start: cursor, end: brk });
    cursor = brk + 1;
  }
  if (cursor <= seatsPerRow) {
    segments.push({ start: cursor, end: seatsPerRow });
  }
  return segments;
}

function isSeatEligible(
  seat: SeatDefinition,
  status: SeatStatus | undefined,
  categoryPreference: SeatCategory | 'any',
): boolean {
  // Available or already selected by the current user can be recommended
  if (status !== 'available' && status !== 'selected') {
    return false;
  }
  if (categoryPreference === 'accessible') {
    return seat.accessible;
  }
  if (categoryPreference !== 'any' && seat.category !== categoryPreference) {
    return false;
  }
  return true;
}

function scoreGroup(
  groupSeats: SeatDefinition[],
  totalRows: number,
  seatsPerRow: number,
  viewingPreference: ViewingPreference,
  aisleAfterSeats: number[],
): number {
  const centerSeatAxis = (seatsPerRow + 1) / 2; // 8.5 for 16 seats
  const avgSeatNumber =
    groupSeats.reduce((sum, s) => sum + s.seatNumber, 0) / groupSeats.length;
  const horizontalOffset = Math.abs(avgSeatNumber - centerSeatAxis);
  const maxHorizontalOffset = seatsPerRow / 2;
  const centerScore = Math.max(
    0,
    45 * (1 - horizontalOffset / maxHorizontalOffset),
  );

  // Row preference band
  const rowIndex = groupSeats[0].rowIndex;
  const idealRowIndex =
    viewingPreference === 'front'
      ? 1.5
      : viewingPreference === 'back'
        ? Math.max(0, totalRows - 2)
        : (totalRows - 1) * 0.48; // ~row E (index 4.3)
  const rowDist = Math.abs(rowIndex - idealRowIndex);
  const rowScore = Math.max(0, 35 * (1 - rowDist / Math.max(1, totalRows - 1)));

  // Center-bank bonus (between primary aisles)
  const firstAisle = aisleAfterSeats[0] ?? 0;
  const lastAisle =
    aisleAfterSeats.length > 1
      ? aisleAfterSeats[aisleAfterSeats.length - 1]
      : seatsPerRow;
  const inCenterBank =
    aisleAfterSeats.length > 1
      ? groupSeats[0].seatNumber > firstAisle &&
        groupSeats[groupSeats.length - 1].seatNumber <= lastAisle
      : true;
  const bankBonus = inCenterBank ? 14 : 4;

  // Premium viewing bonus when 'any' or 'premium'
  const hasPremium = groupSeats.some((s) => s.category === 'premium');
  const tierBonus = hasPremium ? 6 : 3;

  return Math.min(100, Math.round(centerScore + rowScore + bankBonus + tierBonus));
}

function buildGroupExplanation(
  groupSeats: SeatDefinition[],
  score: number,
  seatsPerRow: number,
  aisleAfterSeats: number[],
  viewingPreference: ViewingPreference,
): string {
  const rowLabel = groupSeats[0].rowLabel;
  const nums = groupSeats.map((s) => s.seatNumber);
  const seatRange =
    nums.length === 1 ? `Seat ${nums[0]}` : `Seats ${nums[0]}–${nums[nums.length - 1]}`;
  const centerAxis = (seatsPerRow + 1) / 2;
  const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
  const distFromCenter = Math.abs(avg - centerAxis);

  const alignmentText =
    distFromCenter <= 2
      ? 'dead-center on the screen axis'
      : distFromCenter <= 4.5
        ? 'well-balanced near center axis'
        : 'clean sightline angle';

  const firstAisle = aisleAfterSeats[0] ?? 0;
  const lastAisle =
    aisleAfterSeats.length > 1
      ? aisleAfterSeats[aisleAfterSeats.length - 1]
      : seatsPerRow;
  const inCenterBank =
    aisleAfterSeats.length > 1 &&
    nums[0] > firstAisle &&
    nums[nums.length - 1] <= lastAisle;

  const prefText =
    viewingPreference === 'front'
      ? 'close to screen/stage'
      : viewingPreference === 'back'
        ? 'elevated rear vantage'
        : 'optimal mid-auditorium depth';

  const bankText = inCenterBank ? 'inside the main center section, ' : '';
  return `Row ${rowLabel}, ${seatRange} (score ${score}/100): ${nums.length} contiguous ${
    nums.length === 1 ? 'seat' : 'seats'
  } ${bankText}${alignmentText} with ${prefText} and zero aisles crossed.`;
}

function formatCategoryLabel(groupSeats: SeatDefinition[]): string {
  const cats = new Set(groupSeats.map((s) => s.category));
  if (cats.size === 1) {
    const only = groupSeats[0].category;
    if (only === 'premium') return 'Premium';
    if (only === 'accessible') return 'Accessible';
    return 'Standard';
  }
  return 'Mixed';
}

function findContiguousGroupsForCount(
  input: RecommendationInput,
  count: number,
  isExactMatch: boolean,
): SeatGroupRecommendation[] {
  if (count <= 0) return [];
  const segments = getRowSegments(input.seatsPerRow, input.aisleAfterSeats);
  const byRowAndNum = new Map<string, SeatDefinition>();
  for (const s of input.seats) {
    byRowAndNum.set(`${s.rowLabel}:${s.seatNumber}`, s);
  }

  const candidates: SeatGroupRecommendation[] = [];

  for (const rowLabel of input.rows) {
    for (const seg of segments) {
      // Slide a contiguous window of size `count` strictly within this single segment
      if (seg.end - seg.start + 1 < count) continue;

      for (let startNum = seg.start; startNum <= seg.end - count + 1; startNum++) {
        const windowSeats: SeatDefinition[] = [];
        let valid = true;

        for (let offset = 0; offset < count; offset++) {
          const seat = byRowAndNum.get(`${rowLabel}:${startNum + offset}`);
          if (
            !seat ||
            !isSeatEligible(seat, input.inventory[seat.id], input.categoryPreference)
          ) {
            valid = false;
            break;
          }
          if (
            offset > 0 &&
            (seat.seatNumber !== windowSeats[offset - 1].seatNumber + 1 ||
              seat.segmentIndex !== windowSeats[offset - 1].segmentIndex)
          ) {
            valid = false;
            break;
          }
          windowSeats.push(seat);
        }

        if (!valid) continue;

        const score = scoreGroup(
          windowSeats,
          input.rows.length,
          input.seatsPerRow,
          input.viewingPreference,
          input.aisleAfterSeats,
        );
        const totalPrice = windowSeats.reduce((sum, s) => sum + s.price, 0);

        candidates.push({
          seats: windowSeats,
          rowLabel,
          seatNumbers: windowSeats.map((s) => s.seatNumber),
          categoryLabel: formatCategoryLabel(windowSeats),
          totalPrice,
          score,
          explanation: buildGroupExplanation(
            windowSeats,
            score,
            input.seatsPerRow,
            input.aisleAfterSeats,
            input.viewingPreference,
          ),
          isExactMatch,
        });
      }
    }
  }

  // Deterministic ranking: score desc -> center proximity asc -> price asc -> rowIndex asc -> start seat asc
  const centerAxis = (input.seatsPerRow + 1) / 2;
  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const avgA =
      a.seatNumbers.reduce((s, n) => s + n, 0) / a.seatNumbers.length;
    const avgB =
      b.seatNumbers.reduce((s, n) => s + n, 0) / b.seatNumbers.length;
    const diff = Math.abs(avgA - centerAxis) - Math.abs(avgB - centerAxis);
    if (Math.abs(diff) > 1e-6) return diff;
    if (a.totalPrice !== b.totalPrice) return a.totalPrice - b.totalPrice;
    if (a.seats[0].rowIndex !== b.seats[0].rowIndex) {
      return a.seats[0].rowIndex - b.seats[0].rowIndex;
    }
    return a.seatNumbers[0] - b.seatNumbers[0];
  });

  return candidates;
}

function buildSplitSuggestion(input: RecommendationInput): SplitSuggestion | null {
  const remainingTarget = input.requestedCount;
  if (remainingTarget <= 1) return null;

  const chosenGroups: SeatGroupRecommendation[] = [];
  const usedIds = new Set<string>();
  let needed = remainingTarget;

  // Greedily pick largest contiguous chunks (size remainingTarget-1 down to 1)
  while (needed > 0) {
    let picked: SeatGroupRecommendation | null = null;
    for (let size = Math.min(needed, remainingTarget - 1); size >= 1; size--) {
      const localInventory: Record<string, SeatStatus> = { ...input.inventory };
      for (const id of usedIds) {
        localInventory[id] = 'booked';
      }
      const candidates = findContiguousGroupsForCount(
        { ...input, inventory: localInventory },
        size,
        false,
      );
      if (candidates.length > 0) {
        // Prefer rows close to already chosen groups
        if (chosenGroups.length > 0) {
          const anchorRow = chosenGroups[0].seats[0].rowIndex;
          candidates.sort((a, b) => {
            const rowDistA = Math.abs(a.seats[0].rowIndex - anchorRow);
            const rowDistB = Math.abs(b.seats[0].rowIndex - anchorRow);
            if (rowDistA !== rowDistB) return rowDistA - rowDistB;
            return b.score - a.score;
          });
        }
        picked = candidates[0];
        break;
      }
    }

    if (!picked) break;
    chosenGroups.push(picked);
    for (const s of picked.seats) {
      usedIds.add(s.id);
    }
    needed -= picked.seats.length;
  }

  const totalFound = chosenGroups.reduce((sum, g) => sum + g.seats.length, 0);
  if (totalFound === 0) return null;

  const totalPrice = chosenGroups.reduce((sum, g) => sum + g.totalPrice, 0);
  const partsDesc = chosenGroups
    .map(
      (g) =>
        `Row ${g.rowLabel} (${
          g.seatNumbers.length === 1
            ? `Seat ${g.seatNumbers[0]}`
            : `Seats ${g.seatNumbers[0]}–${g.seatNumbers[g.seatNumbers.length - 1]}`
        })`,
    )
    .join(' + ');

  return {
    groups: chosenGroups,
    totalSeats: totalFound,
    totalPrice,
    explanation:
      totalFound === input.requestedCount
        ? `No single contiguous block of ${input.requestedCount} seats is open without crossing an aisle or occupied seat. Best split option: ${partsDesc}.`
        : `Only ${totalFound} matching seats remain available (${partsDesc}).`,
  };
}

function deduplicateAlternatives(
  candidates: SeatGroupRecommendation[],
  best: SeatGroupRecommendation | null,
  limit: number,
): SeatGroupRecommendation[] {
  const result: SeatGroupRecommendation[] = [];
  const usedSeatIds = new Set<string>(best ? best.seats.map((s) => s.id) : []);

  // First pass: pick non-overlapping alternatives so users get genuinely distinct options
  for (const cand of candidates) {
    if (result.length >= limit) break;
    const overlaps = cand.seats.some((s) => usedSeatIds.has(s.id));
    if (!overlaps) {
      result.push(cand);
      for (const s of cand.seats) usedSeatIds.add(s.id);
    }
  }

  // Second pass if fewer than limit distinct options exist
  if (result.length < limit) {
    const bestKey = best ? best.seats.map((s) => s.id).join(',') : '';
    const seenKeys = new Set<string>([
      bestKey,
      ...result.map((r) => r.seats.map((s) => s.id).join(',')),
    ]);
    for (const cand of candidates) {
      if (result.length >= limit) break;
      const key = cand.seats.map((s) => s.id).join(',');
      if (!seenKeys.has(key)) {
        result.push(cand);
        seenKeys.add(key);
      }
    }
  }

  return result;
}

export function recommendSeats(input: RecommendationInput): RecommendationResult {
  if (
    !Number.isFinite(input.requestedCount) ||
    !Number.isInteger(input.requestedCount) ||
    input.requestedCount < 1 ||
    input.requestedCount > 8
  ) {
    return {
      requestedCount: input.requestedCount,
      isInvalidQuantity: true,
      bestGroup: null,
      alternatives: [],
      splitSuggestion: null,
      summaryExplanation:
        'Requested ticket quantity must be an integer between 1 and 8 seats.',
    };
  }

  const count = input.requestedCount;
  const normalizedInput: RecommendationInput = { ...input, requestedCount: count };

  const exactMatches = findContiguousGroupsForCount(normalizedInput, count, true);
  if (exactMatches.length > 0) {
    const bestGroup = exactMatches[0];
    const alternatives = deduplicateAlternatives(exactMatches, bestGroup, 4);
    return {
      requestedCount: count,
      bestGroup,
      alternatives,
      splitSuggestion: null,
      summaryExplanation: bestGroup.explanation,
    };
  }

  // Fallback: look for the largest contiguous sub-group (e.g., 3 when 4 requested) + split suggestion
  const fallbackAlternatives: SeatGroupRecommendation[] = [];
  for (let subSize = count - 1; subSize >= 1; subSize--) {
    const subMatches = findContiguousGroupsForCount(
      normalizedInput,
      subSize,
      false,
    );
    for (const m of subMatches) {
      if (fallbackAlternatives.length < 4) {
        fallbackAlternatives.push(m);
      }
    }
    if (fallbackAlternatives.length >= 4) break;
  }

  const splitSuggestion = buildSplitSuggestion(normalizedInput);

  const summaryExplanation = splitSuggestion
    ? splitSuggestion.explanation
    : `No ${count} contiguous available seats match your current category filter without crossing an aisle or occupied seat.`;

  return {
    requestedCount: count,
    bestGroup: null,
    alternatives: fallbackAlternatives,
    splitSuggestion,
    summaryExplanation,
  };
}
