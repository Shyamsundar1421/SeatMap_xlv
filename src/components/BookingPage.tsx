import {
  Accessibility,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Minus,
  Plus,
  RefreshCw,
  Slash,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { HoldCountdown } from './HoldCountdown';
import { computeOrderTotals, formatCurrency } from '../data/catalog';
import { recommendSeats } from '../engine/seatRecommendation';
import type {
  SeatCategory,
  SeatGroupRecommendation,
  SeatStatus,
  SeatWithStatus,
  ShowtimeOption,
  VenueShow,
  ViewingPreference,
} from '../types/seatmap';

interface BookingPageProps {
  shows: VenueShow[];
  activeShow: VenueShow;
  activeShowtime: ShowtimeOption;
  seats: SeatWithStatus[];
  requestedCount: number;
  sessionHoldExpiresAt: number | null;
  serverTimeOffsetMs: number;
  loading: boolean;
  inventoryError: string | null;
  syncingHold: boolean;
  conflictNotice: string | null;
  onDismissConflict: () => void;
  onChangeShowtime: (showId: string, showtimeId: string) => void;
  onChangeRequestedCount: (count: number) => void;
  onApplyHoldSeatIds: (seatIds: string[]) => Promise<void>;
  onRefreshInventory: () => Promise<void>;
  onBackToDetails: () => void;
  onContinueToCheckout: () => void;
}

export function BookingPage({
  shows,
  activeShow,
  activeShowtime,
  seats,
  requestedCount,
  sessionHoldExpiresAt,
  serverTimeOffsetMs,
  loading,
  inventoryError,
  syncingHold,
  conflictNotice,
  onDismissConflict,
  onChangeShowtime,
  onChangeRequestedCount,
  onApplyHoldSeatIds,
  onRefreshInventory,
  onBackToDetails,
  onContinueToCheckout,
}: BookingPageProps) {
  const [categoryPref, setCategoryPref] = useState<SeatCategory | 'any'>('any');
  const [viewingPref, setViewingPref] = useState<ViewingPreference>('center');
  const [showAlternatives, setShowAlternatives] = useState(false);
  const [focusedSeat, setFocusedSeat] = useState<SeatWithStatus | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState<string>('');
  const [quantityNotice, setQuantityNotice] = useState<string | null>(null);
  const [mobileZoomMode, setMobileZoomMode] = useState<'scroll' | 'fit'>('scroll');

  const seatButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const inventoryMap = useMemo(() => {
    const map: Record<string, SeatStatus> = {};
    for (const s of seats) {
      map[s.id] = s.status;
    }
    return map;
  }, [seats]);

  const selectedSeats = useMemo(
    () =>
      seats
        .filter((s) => s.status === 'selected')
        .sort((a, b) =>
          a.rowIndex !== b.rowIndex
            ? a.rowIndex - b.rowIndex
            : a.seatNumber - b.seatNumber,
        ),
    [seats],
  );

  const selectedIdsSet = useMemo(
    () => new Set(selectedSeats.map((s) => s.id)),
    [selectedSeats],
  );

  const recommendation = useMemo(
    () =>
      recommendSeats({
        seats,
        rows: activeShow.rows,
        seatsPerRow: activeShow.seatsPerRow,
        aisleAfterSeats: activeShow.aisleAfterSeats,
        inventory: inventoryMap,
        requestedCount,
        categoryPreference: categoryPref,
        viewingPreference: viewingPref,
      }),
    [
      seats,
      activeShow.rows,
      activeShow.seatsPerRow,
      activeShow.aisleAfterSeats,
      inventoryMap,
      requestedCount,
      categoryPref,
      viewingPref,
    ],
  );

  const recommendedIdsSet = useMemo(
    () => new Set(recommendation.bestGroup?.seats.map((s) => s.id) ?? []),
    [recommendation.bestGroup],
  );

  const counts = useMemo(() => {
    let available = 0;
    let booked = 0;
    let held = 0;
    let blocked = 0;
    for (const s of seats) {
      if (s.status === 'available' || s.status === 'selected') available += 1;
      else if (s.status === 'booked') booked += 1;
      else if (s.status === 'held') held += 1;
      else if (s.status === 'blocked') blocked += 1;
    }
    return { available, booked, held, blocked };
  }, [seats]);

  const totals = useMemo(() => computeOrderTotals(selectedSeats), [selectedSeats]);

  const seatsByRow = useMemo(() => {
    const map = new Map<string, SeatWithStatus[]>();
    for (const row of activeShow.rows) {
      map.set(row, []);
    }
    for (const seat of seats) {
      const list = map.get(seat.rowLabel);
      if (list) list.push(seat);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.seatNumber - b.seatNumber);
    }
    return map;
  }, [activeShow.rows, seats]);

  const handleSeatToggle = useCallback(
    async (seat: SeatWithStatus) => {
      setQuantityNotice(null);
      if (seat.status === 'booked') {
        const msg = `Row ${seat.rowLabel} Seat ${seat.seatNumber} is already booked and cannot be selected.`;
        setLiveAnnouncement(msg);
        setQuantityNotice(msg);
        return;
      }
      if (seat.status === 'blocked') {
        const msg = `Row ${seat.rowLabel} Seat ${seat.seatNumber} is blocked by venue operations.`;
        setLiveAnnouncement(msg);
        setQuantityNotice(msg);
        return;
      }
      if (seat.status === 'held') {
        const msg = `Row ${seat.rowLabel} Seat ${seat.seatNumber} is temporarily held by another active session.`;
        setLiveAnnouncement(msg);
        setQuantityNotice(msg);
        return;
      }

      const isAlreadySelected = selectedIdsSet.has(seat.id);
      if (!isAlreadySelected && selectedSeats.length >= requestedCount) {
        const msg = `You requested ${requestedCount} ${
          requestedCount === 1 ? 'ticket' : 'tickets'
        }. Deselect a seat or increase ticket quantity to add another.`;
        setLiveAnnouncement(msg);
        setQuantityNotice(msg);
        return;
      }

      const nextIds = isAlreadySelected
        ? selectedSeats.filter((s) => s.id !== seat.id).map((s) => s.id)
        : [...selectedSeats.map((s) => s.id), seat.id];

      await onApplyHoldSeatIds(nextIds);
      setLiveAnnouncement(
        isAlreadySelected
          ? `Deselected Row ${seat.rowLabel} Seat ${seat.seatNumber}.`
          : `Selected Row ${seat.rowLabel} Seat ${seat.seatNumber}, ${seat.category}, ${formatCurrency(seat.price)}.`,
      );
    },
    [selectedIdsSet, selectedSeats, requestedCount, onApplyHoldSeatIds],
  );

  const handleTicketCountChange = async (nextCount: number) => {
    const clamped = Math.max(1, Math.min(8, nextCount));
    setQuantityNotice(null);
    onChangeRequestedCount(clamped);
    if (selectedSeats.length > clamped) {
      await onApplyHoldSeatIds(selectedSeats.slice(0, clamped).map((s) => s.id));
    }
  };

  const handleSelectGroup = async (group: SeatGroupRecommendation) => {
    setQuantityNotice(null);
    const ids = group.seats.map((s) => s.id);
    if (group.seats.length !== requestedCount) {
      onChangeRequestedCount(group.seats.length);
    }
    await onApplyHoldSeatIds(ids);
    setLiveAnnouncement(
      `Selected recommended ${group.seats.length} seats in Row ${group.rowLabel}: Seats ${group.seatNumbers.join(', ')}.`,
    );
  };

  const handleSelectSplit = async () => {
    if (!recommendation.splitSuggestion) return;
    setQuantityNotice(null);
    const ids = recommendation.splitSuggestion.groups.flatMap((g) =>
      g.seats.map((s) => s.id),
    );
    await onApplyHoldSeatIds(ids);
    setLiveAnnouncement(`Selected split seating across ${ids.length} seats.`);
  };

  const handleFocusManualGrid = () => {
    const target =
      seats.find((s) => s.status === 'available' && s.rowLabel === 'E' && s.seatNumber >= 5) ??
      seats.find((s) => s.status === 'available') ??
      seats[0];
    if (target) {
      seatButtonRefs.current[target.id]?.focus();
      setFocusedSeat(target);
      setLiveAnnouncement(
        `Focused Row ${target.rowLabel} Seat ${target.seatNumber}. Use arrow keys to move and Enter or Space to select.`,
      );
    }
  };

  const handleSeatKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    seat: SeatWithStatus,
  ) => {
    let nextRow = seat.rowIndex;
    let nextNum = seat.seatNumber;

    if (e.key === 'ArrowRight') nextNum += 1;
    else if (e.key === 'ArrowLeft') nextNum -= 1;
    else if (e.key === 'ArrowDown') nextRow += 1;
    else if (e.key === 'ArrowUp') nextRow -= 1;
    else if (e.key === 'Home') nextNum = 1;
    else if (e.key === 'End') nextNum = activeShow.seatsPerRow;
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      void handleSeatToggle(seat);
      return;
    } else {
      return;
    }

    e.preventDefault();
    if (nextRow < 0 || nextRow >= activeShow.rows.length) return;
    if (nextNum < 1 || nextNum > activeShow.seatsPerRow) return;

    const targetRowLabel = activeShow.rows[nextRow];
    const targetSeat = seats.find(
      (s) => s.rowLabel === targetRowLabel && s.seatNumber === nextNum,
    );
    if (targetSeat) {
      seatButtonRefs.current[targetSeat.id]?.focus();
      setFocusedSeat(targetSeat);
    }
  };

  const aisleSet = useMemo(
    () => new Set(activeShow.aisleAfterSeats),
    [activeShow.aisleAfterSeats],
  );

  const canContinue =
    selectedSeats.length === requestedCount && selectedSeats.length > 0 && !syncingHold;

  return (
    <div className="flex-1 bg-[#07090E] text-slate-100">
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Top Show Context Bar */}
      <div className="bg-[#0B0E17] border-b border-white/[0.08]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <button
                type="button"
                onClick={onBackToDetails}
                className="inline-flex items-center gap-1 text-slate-300 hover:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Show Details</span>
              </button>
              <span aria-hidden="true">·</span>
              <span className="text-blue-400 font-medium">
                {activeShow.bookingTypeLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span>{activeShow.venueName}</span>
              <span aria-hidden="true">·</span>
              <span>{activeShowtime.auditoriumName}</span>
            </div>
            <h1 className="mt-1 font-display text-xl sm:text-2xl font-bold text-white truncate">
              {activeShow.title}
            </h1>
            <p className="mt-0.5 text-xs sm:text-sm text-slate-400">
              {activeShowtime.dateLabel} · {activeShowtime.timeLabel} ·{' '}
              <span className="font-mono tabular-nums text-slate-300">
                {counts.available} of {seats.length} seats open
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 lg:shrink-0 max-w-full">
            <select
              aria-label="Switch show"
              value={`${activeShow.id}::${activeShowtime.id}`}
              onChange={(e) => {
                const [sid, stid] = e.target.value.split('::');
                onChangeShowtime(sid, stid);
              }}
              className="px-3 py-2 text-xs bg-[#0E131F] border border-white/[0.12] rounded-lg text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer w-full sm:w-auto sm:max-w-[260px]"
            >
              {shows.map((show) =>
                show.showtimes.map((st) => (
                  <option key={`${show.id}::${st.id}`} value={`${show.id}::${st.id}`}>
                    {show.title} · {st.dateLabel} {st.timeLabel}
                  </option>
                )),
              )}
            </select>

            <div className="flex items-center border border-white/[0.12] bg-[#0E131F] rounded-lg overflow-hidden">
              <span className="px-3 text-xs text-slate-400 whitespace-nowrap">
                Tickets
              </span>
              <button
                type="button"
                aria-label="Decrease ticket count"
                disabled={requestedCount <= 1 || syncingHold}
                onClick={() => void handleTicketCountChange(requestedCount - 1)}
                className="p-2 text-slate-200 hover:bg-white/[0.06] disabled:opacity-40 cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <span className="px-2.5 text-xs font-mono tabular-nums font-semibold text-white">
                {requestedCount}
              </span>
              <button
                type="button"
                aria-label="Increase ticket count"
                disabled={requestedCount >= 8 || syncingHold}
                onClick={() => void handleTicketCountChange(requestedCount + 1)}
                className="p-2 text-slate-200 hover:bg-white/[0.06] disabled:opacity-40 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => void onRefreshInventory()}
              aria-label="Refresh live seat availability"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-300 bg-[#0E131F] border border-white/[0.12] rounded-lg hover:text-white hover:border-white/25 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </button>
          </div>
        </div>
      </div>

      {/* Network Error Banner */}
      {inventoryError && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-5">
          <div
            role="alert"
            className="bg-red-950/50 border border-red-500/50 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3"
          >
            <p className="text-xs text-red-200">{inventoryError}</p>
            <button
              type="button"
              onClick={() => void onRefreshInventory()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-500 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Retry
            </button>
          </div>
        </div>
      )}

      {/* Conflict Alert Banner */}
      {conflictNotice && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-5">
          <div
            role="alert"
            className="bg-amber-950/50 border border-amber-500/50 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle
                className="w-5 h-5 text-amber-400 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div>
                <p className="text-sm font-semibold text-amber-200">
                  Seat Availability Updated
                </p>
                <p className="mt-0.5 text-xs text-amber-200/80">{conflictNotice}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {recommendation.bestGroup && (
                <button
                  type="button"
                  onClick={() => {
                    onDismissConflict();
                    void handleSelectGroup(recommendation.bestGroup!);
                  }}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-950 bg-amber-400 rounded-lg hover:bg-amber-300 cursor-pointer whitespace-nowrap"
                >
                  Select Alternative Seats
                </button>
              )}
              <button
                type="button"
                onClick={onDismissConflict}
                aria-label="Dismiss conflict alert"
                className="p-1.5 text-amber-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Layout */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-5 min-w-0">
          {/* Recommendation Engine Card */}
          <section
            aria-label="Intelligent seat recommendation"
            className="bg-[#0E131F] border border-white/[0.1] rounded-2xl p-5 shadow-[0_16px_40px_-20px_rgba(0,0,0,0.8)]"
          >
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
              <div>
                <p className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400">
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  Adjacent-Seat Engine · Highlighted in Emerald on Map
                </p>
                <h2 className="mt-1 font-display text-base sm:text-lg font-bold text-white">
                  Find the best seats for your group.
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Seat category preference"
                  value={categoryPref}
                  onChange={(e) => setCategoryPref(e.target.value as SeatCategory | 'any')}
                  className="px-2.5 py-1.5 text-xs bg-[#07090E] border border-white/[0.12] rounded-lg text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="any">Any Category</option>
                  <option value="standard">
                    Standard ({formatCurrency(activeShow.standardPrice)})
                  </option>
                  <option value="premium">
                    Premium ({formatCurrency(activeShow.premiumPrice)})
                  </option>
                  <option value="accessible">
                    Accessible ({formatCurrency(activeShow.accessiblePrice)})
                  </option>
                </select>

                <select
                  aria-label="Viewing preference"
                  value={viewingPref}
                  onChange={(e) => setViewingPref(e.target.value as ViewingPreference)}
                  className="px-2.5 py-1.5 text-xs bg-[#07090E] border border-white/[0.12] rounded-lg text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
                >
                  <option value="center">Center Best</option>
                  <option value="front">Front / Closer</option>
                  <option value="back">Back / Elevated</option>
                </select>

                <button
                  type="button"
                  disabled={syncingHold || (!recommendation.bestGroup && !recommendation.splitSuggestion)}
                  onClick={() => {
                    if (recommendation.bestGroup) {
                      void handleSelectGroup(recommendation.bestGroup);
                    } else if (recommendation.splitSuggestion) {
                      void handleSelectSplit();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-300 bg-emerald-950/60 border border-emerald-500/40 rounded-lg hover:bg-emerald-900/60 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  Find Best Seats
                </button>
              </div>
            </div>

            {recommendation.bestGroup ? (
              <div className="mt-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    <span className="font-display font-bold text-white">
                      Row {recommendation.bestGroup.rowLabel}
                    </span>
                    <span aria-hidden="true" className="text-slate-600">
                      ·
                    </span>
                    <span className="font-mono font-semibold text-emerald-400">
                      Seats {recommendation.bestGroup.seatNumbers.join(', ')}
                    </span>
                    <span aria-hidden="true" className="text-slate-600">
                      ·
                    </span>
                    <span className="text-slate-300">
                      {recommendation.bestGroup.categoryLabel}
                    </span>
                    <span aria-hidden="true" className="text-slate-600">
                      ·
                    </span>
                    <span className="font-mono tabular-nums font-bold text-white">
                      {formatCurrency(recommendation.bestGroup.totalPrice)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {recommendation.bestGroup.explanation}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={syncingHold}
                    onClick={() => void handleSelectGroup(recommendation.bestGroup!)}
                    className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg shadow-[0_0_16px_rgba(37,99,235,0.35)] hover:bg-blue-500 active:scale-[0.98] disabled:opacity-50 cursor-pointer whitespace-nowrap transition-all"
                  >
                    Select Recommended Seats
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAlternatives((p) => !p)}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-200 bg-[#151B2B] border border-white/[0.1] rounded-lg hover:bg-[#1C2438] cursor-pointer whitespace-nowrap"
                  >
                    View Alternatives ({recommendation.alternatives.length})
                    {showAlternatives ? (
                      <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={handleFocusManualGrid}
                    className="px-3 py-2 text-xs font-medium text-slate-300 hover:text-white cursor-pointer whitespace-nowrap"
                  >
                    Choose Manually
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <p className="text-xs text-amber-300 leading-relaxed">
                  {recommendation.summaryExplanation}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  {recommendation.splitSuggestion && (
                    <button
                      type="button"
                      disabled={syncingHold}
                      onClick={() => void handleSelectSplit()}
                      className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-500 cursor-pointer"
                    >
                      Select Best Split Group (
                      {formatCurrency(recommendation.splitSuggestion.totalPrice)})
                    </button>
                  )}
                  {recommendation.alternatives.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowAlternatives((p) => !p)}
                      className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-200 bg-[#151B2B] border border-white/[0.1] rounded-lg hover:bg-[#1C2438] cursor-pointer"
                    >
                      View Smaller Groups ({recommendation.alternatives.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleFocusManualGrid}
                    className="px-3 py-2 text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
                  >
                    Choose Manually
                  </button>
                </div>
              </div>
            )}

            {showAlternatives && recommendation.alternatives.length > 0 && (
              <div className="mt-4 pt-4 border-t border-white/[0.08] grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {recommendation.alternatives.map((alt, idx) => (
                  <div
                    key={`${alt.rowLabel}-${alt.seatNumbers.join('-')}-${idx}`}
                    className="bg-[#07090E] border border-white/[0.08] rounded-lg p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white">
                        Row {alt.rowLabel} · Seats {alt.seatNumbers.join(', ')}
                      </p>
                      <p className="text-[11px] text-slate-400 font-mono tabular-nums">
                        {alt.categoryLabel} · Score {alt.score}/100 ·{' '}
                        {formatCurrency(alt.totalPrice)}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={syncingHold}
                      onClick={() => void handleSelectGroup(alt)}
                      className="px-2.5 py-1.5 text-xs font-semibold text-blue-300 bg-blue-950/60 border border-blue-700/40 rounded-md hover:bg-blue-900/60 cursor-pointer shrink-0"
                    >
                      Select
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Interactive 10x16 Seating Layout Centerpiece */}
          <section
            aria-label="Interactive seating layout"
            className="relative overflow-hidden bg-[#0B0F1A] border border-white/[0.1] rounded-2xl p-4 sm:p-6 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.85)]"
          >
            {/* Atmospheric Screen Projection Glow */}
            <div
              className="absolute inset-x-0 top-0 h-44 bg-[radial-gradient(ellipse_at_top,rgba(59,130,246,0.14),transparent_72%)] pointer-events-none"
              aria-hidden="true"
            />

            <div className="relative z-10 flex flex-wrap items-center justify-between gap-3 mb-5">
              <div className="text-xs text-slate-400 min-h-[20px]">
                {quantityNotice ? (
                  <span className="text-amber-300 font-medium">{quantityNotice}</span>
                ) : focusedSeat ? (
                  <span className="text-slate-200">
                    <span className="font-mono font-semibold text-white">
                      Row {focusedSeat.rowLabel} · Seat {focusedSeat.seatNumber}
                    </span>{' '}
                    ·{' '}
                    <span className="capitalize">{focusedSeat.category}</span> ·{' '}
                    <span className="font-mono tabular-nums text-blue-400">
                      {formatCurrency(focusedSeat.price)}
                    </span>{' '}
                    ·{' '}
                    <span className="capitalize">
                      {focusedSeat.status === 'held'
                        ? 'Held by another session'
                        : focusedSeat.status}
                    </span>
                    {recommendedIdsSet.has(focusedSeat.id) &&
                    focusedSeat.status === 'available'
                      ? ' · Recommended match'
                      : ''}
                  </span>
                ) : (
                  <span>
                    Click a seat or use Arrow keys + Enter/Space to select (Rows A–J, Seats 1–16)
                  </span>
                )}
              </div>

              <div className="sm:hidden flex items-center gap-1 p-0.5 bg-[#07090E] border border-white/[0.1] rounded-md">
                <button
                  type="button"
                  onClick={() => setMobileZoomMode('scroll')}
                  className={`px-2 py-1 text-[11px] rounded cursor-pointer ${
                    mobileZoomMode === 'scroll'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400'
                  }`}
                >
                  Tap Size
                </button>
                <button
                  type="button"
                  onClick={() => setMobileZoomMode('fit')}
                  className={`px-2 py-1 text-[11px] rounded cursor-pointer ${
                    mobileZoomMode === 'fit'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400'
                  }`}
                >
                  Fit Row
                </button>
              </div>
            </div>

            <div className="relative z-10 overflow-x-auto pb-2">
              <div
                className={
                  mobileZoomMode === 'fit'
                    ? 'w-full min-w-[290px]'
                    : 'min-w-[640px] md:min-w-0 md:w-full'
                }
              >
                {/* Curved Cinema / Stage Screen Indicator */}
                <div className="max-w-lg mx-auto mb-7 text-center">
                  <svg
                    viewBox="0 0 420 22"
                    className="w-full h-5 overflow-visible"
                    aria-hidden="true"
                  >
                    <defs>
                      <linearGradient id="screenArc" x1="0%" y1="0%" x2="100%" y2="0%">
                        <stop offset="0%" stopColor="rgba(59,130,246,0.1)" />
                        <stop offset="50%" stopColor="#60A5FA" />
                        <stop offset="100%" stopColor="rgba(59,130,246,0.1)" />
                      </linearGradient>
                    </defs>
                    <path
                      d="M 14 18 Q 210 2 406 18"
                      fill="none"
                      stroke="url(#screenArc)"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                    />
                  </svg>
                  <p className="mt-1 text-[10px] font-mono tracking-[0.3em] text-slate-400 uppercase">
                    {activeShowtime.screenLabel}
                  </p>
                </div>

                {/* Rows A to J, Seats 1 to 16 */}
                <div className="space-y-2" role="grid" aria-label="Auditorium seating grid">
                  {activeShow.rows.map((rowLabel) => {
                    const rowSeats = seatsByRow.get(rowLabel) ?? [];
                    return (
                      <div
                        key={rowLabel}
                        role="row"
                        className="flex items-center justify-center gap-1 sm:gap-1.5 lg:gap-1 xl:gap-1.5"
                      >
                        <span
                          aria-hidden="true"
                          className="w-5 text-[11px] font-mono font-semibold text-slate-500 text-right pr-1 shrink-0"
                        >
                          {rowLabel}
                        </span>

                        {rowSeats.map((seat) => {
                          const hasAisle = aisleSet.has(seat.seatNumber);
                          const isSelected = seat.status === 'selected';
                          const isBooked = seat.status === 'booked';
                          const isHeldOther = seat.status === 'held';
                          const isBlocked = seat.status === 'blocked';
                          const isRecommended =
                            !isSelected &&
                            seat.status === 'available' &&
                            recommendedIdsSet.has(seat.id);
                          const isPremium = seat.category === 'premium';
                          const isAcc = seat.accessible;

                          const statusLabel = isBooked
                            ? 'Booked'
                            : isHeldOther
                              ? 'Temporarily held by another session'
                              : isBlocked
                                ? 'Blocked'
                                : isSelected
                                  ? 'Selected'
                                  : isRecommended
                                    ? 'Recommended Available'
                                    : 'Available';

                          return (
                            <div
                              key={seat.id}
                              role="gridcell"
                              className={`flex items-center ${
                                hasAisle
                                  ? mobileZoomMode === 'fit'
                                    ? 'mr-1.5 sm:mr-4 lg:mr-2.5 xl:mr-4'
                                    : 'mr-3.5 sm:mr-4 lg:mr-2.5 xl:mr-4'
                                  : ''
                              }`}
                            >
                              <button
                                ref={(el) => {
                                  seatButtonRefs.current[seat.id] = el;
                                }}
                                type="button"
                                aria-disabled={isBooked || isHeldOther || isBlocked}
                                aria-pressed={isSelected}
                                aria-label={`Row ${seat.rowLabel}, Seat ${seat.seatNumber}, ${seat.category}, ${formatCurrency(seat.price)}, ${statusLabel}`}
                                title={`Row ${seat.rowLabel} Seat ${seat.seatNumber} · ${seat.category} · ${formatCurrency(seat.price)} · ${statusLabel}`}
                                onClick={() => void handleSeatToggle(seat)}
                                onKeyDown={(e) => handleSeatKeyDown(e, seat)}
                                onMouseEnter={() => setFocusedSeat(seat)}
                                onFocus={() => setFocusedSeat(seat)}
                                className={`${
                                  mobileZoomMode === 'fit'
                                    ? 'w-[16px] h-[22px] sm:w-7 sm:h-7 md:w-8 md:h-8 lg:w-7 lg:h-7 xl:w-8 xl:h-8 text-[8px] sm:text-[10px]'
                                    : 'w-9 h-9 sm:w-7 sm:h-7 md:w-8 md:h-8 lg:w-7 lg:h-7 xl:w-8 xl:h-8 text-[10px]'
                                } relative rounded-md border font-mono font-semibold flex items-center justify-center transition-all duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 focus-visible:ring-offset-1 focus-visible:ring-offset-[#0B0F1A] ${
                                  isSelected
                                    ? 'bg-blue-600 border-blue-300 text-white shadow-[0_0_16px_rgba(37,99,235,0.65)] scale-105 cursor-pointer'
                                    : isBooked
                                      ? 'bg-[#161B26] border-[#22293A] text-slate-600 cursor-not-allowed'
                                      : isHeldOther
                                        ? 'bg-amber-950/50 border-amber-500/60 text-amber-300 cursor-not-allowed'
                                        : isBlocked
                                          ? 'bg-[#10131C] border-[#1E2331] text-slate-600 cursor-not-allowed opacity-70'
                                          : isRecommended
                                            ? 'bg-emerald-950/60 border-emerald-400 text-emerald-200 shadow-[0_0_12px_rgba(16,185,129,0.28)] hover:bg-emerald-900/70 hover:scale-110 cursor-pointer'
                                            : isAcc
                                              ? 'bg-[#0B1E30] border-sky-400/70 text-sky-300 hover:bg-sky-950 hover:scale-105 cursor-pointer'
                                              : isPremium
                                                ? 'bg-[#171B30] border-indigo-400/60 text-indigo-200 hover:border-indigo-300 hover:bg-indigo-950/60 hover:scale-105 cursor-pointer'
                                                : 'bg-[#090D16] border-white/[0.15] text-slate-300 hover:border-blue-400 hover:text-white hover:scale-105 cursor-pointer'
                                }`}
                              >
                                {isSelected ? (
                                  <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                                ) : isBooked ? (
                                  <Slash className="w-3 h-3 text-slate-600" aria-hidden="true" />
                                ) : isHeldOther ? (
                                  <Clock className="w-3 h-3 text-amber-400" aria-hidden="true" />
                                ) : isBlocked ? (
                                  <X className="w-3 h-3 text-slate-600" aria-hidden="true" />
                                ) : isAcc ? (
                                  <Accessibility className="w-3.5 h-3.5 text-sky-300" aria-hidden="true" />
                                ) : (
                                  <span>{seat.seatNumber}</span>
                                )}
                              </button>
                            </div>
                          );
                        })}

                        <span
                          aria-hidden="true"
                          className="w-5 text-[11px] font-mono font-semibold text-slate-500 pl-1 shrink-0"
                        >
                          {rowLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Seat Legend */}
            <div className="relative z-10 mt-6 pt-4 border-t border-white/[0.08] flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 h-4 rounded bg-[#090D16] border border-white/[0.15] inline-block" />
                Standard ({formatCurrency(activeShow.standardPrice)})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 h-4 rounded bg-[#171B30] border border-indigo-400/60 inline-block" />
                Premium ({formatCurrency(activeShow.premiumPrice)})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 h-4 rounded bg-emerald-950/60 border border-emerald-400 inline-block" />
                Recommended
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 h-4 rounded bg-blue-600 border border-blue-300 inline-flex items-center justify-center">
                  <Check className="w-2.5 h-2.5 text-white" aria-hidden="true" />
                </span>
                Selected
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 h-4 rounded bg-[#161B26] border border-[#22293A] inline-flex items-center justify-center">
                  <Slash className="w-2.5 h-2.5 text-slate-500" aria-hidden="true" />
                </span>
                Booked
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 h-4 rounded bg-amber-950/50 border border-amber-500/60 inline-flex items-center justify-center">
                  <Clock className="w-2.5 h-2.5 text-amber-400" aria-hidden="true" />
                </span>
                Held
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 h-4 rounded bg-[#10131C] border border-[#1E2331] inline-flex items-center justify-center">
                  <X className="w-2.5 h-2.5 text-slate-500" aria-hidden="true" />
                </span>
                Blocked
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 h-4 rounded bg-[#0B1E30] border border-sky-400/70 inline-flex items-center justify-center">
                  <Accessibility className="w-2.5 h-2.5 text-sky-300" aria-hidden="true" />
                </span>
                Accessible
              </span>
            </div>
          </section>
        </div>

        {/* Sticky Booking Summary Panel */}
        <aside
          aria-label="Selected seats and price summary"
          className="lg:col-span-4 bg-[#0E131F] border border-white/[0.1] rounded-2xl lg:sticky lg:top-20 overflow-hidden shadow-[0_24px_60px_-24px_rgba(0,0,0,0.85)]"
        >
          <div className="p-5 border-b border-white/[0.08]">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  Booking Summary
                </h2>
                <p className="mt-0.5 text-xs font-mono tabular-nums text-slate-400">
                  {selectedSeats.length} of {requestedCount} tickets selected
                </p>
              </div>
              {selectedSeats.length > 0 && (
                <button
                  type="button"
                  disabled={syncingHold}
                  onClick={() => void onApplyHoldSeatIds([])}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  Clear
                </button>
              )}
            </div>

            {selectedSeats.length > 0 && sessionHoldExpiresAt && (
              <HoldCountdown
                expiresAt={sessionHoldExpiresAt}
                serverTimeOffsetMs={serverTimeOffsetMs}
                variant="panel"
              />
            )}
          </div>

          <div className="p-5 max-h-72 overflow-y-auto">
            {selectedSeats.length === 0 ? (
              <p className="text-xs text-slate-400 leading-relaxed py-4 text-center">
                No seats selected yet. Accept the green-highlighted recommendation or click {requestedCount} available seats on the map.
              </p>
            ) : (
              <ul className="divide-y divide-white/[0.06]">
                {selectedSeats.map((seat) => (
                  <li
                    key={seat.id}
                    className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div>
                      <p className="text-sm font-semibold text-white font-mono">
                        Row {seat.rowLabel} · Seat {seat.seatNumber}
                      </p>
                      <p className="text-xs text-slate-400 capitalize">
                        {seat.category}
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono tabular-nums text-sm font-semibold text-white">
                        {formatCurrency(seat.price)}
                      </span>
                      <button
                        type="button"
                        disabled={syncingHold}
                        onClick={() => void handleSeatToggle(seat)}
                        aria-label={`Remove Row ${seat.rowLabel} Seat ${seat.seatNumber}`}
                        className="p-1 text-slate-400 hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="p-5 bg-[#090D16] border-t border-white/[0.08]">
            <dl className="space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-400">
                <dt>Tickets ({selectedSeats.length})</dt>
                <dd className="font-mono tabular-nums text-slate-200">
                  {formatCurrency(totals.subtotal)}
                </dd>
              </div>
              <div className="flex items-center justify-between text-slate-400">
                <dt>Booking Fee (8%)</dt>
                <dd className="font-mono tabular-nums text-slate-200">
                  {formatCurrency(totals.serviceFee)}
                </dd>
              </div>
              <div className="pt-2.5 border-t border-white/[0.08] flex items-center justify-between text-sm font-bold text-white">
                <dt>Total Price</dt>
                <dd className="font-mono tabular-nums">
                  {formatCurrency(totals.total)}
                </dd>
              </div>
            </dl>

            <button
              type="button"
              disabled={!canContinue}
              onClick={onContinueToCheckout}
              className="mt-4 w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-white bg-blue-600 rounded-lg shadow-[0_0_20px_rgba(37,99,235,0.35)] hover:bg-blue-500 active:scale-[0.99] disabled:bg-[#171C28] disabled:text-slate-500 disabled:shadow-none disabled:cursor-not-allowed transition-all cursor-pointer"
            >
              <span>
                {selectedSeats.length === 0
                  ? `Select ${requestedCount} ${requestedCount === 1 ? 'Seat' : 'Seats'}`
                  : selectedSeats.length < requestedCount
                    ? `Select ${requestedCount - selectedSeats.length} More ${
                        requestedCount - selectedSeats.length === 1 ? 'Seat' : 'Seats'
                      }`
                    : `Continue to Checkout (${formatCurrency(totals.total)})`}
              </span>
              {canContinue && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
            </button>

            {selectedSeats.length > 0 && selectedSeats.length < requestedCount && (
              <button
                type="button"
                onClick={() => void handleTicketCountChange(selectedSeats.length)}
                className="mt-2.5 w-full text-center text-xs text-blue-400 hover:text-blue-300 cursor-pointer"
              >
                Or adjust ticket count to {selectedSeats.length}
              </button>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
