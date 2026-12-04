import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Clock,
  MapPin,
  Minus,
  Plus,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatCurrency } from '../data/catalog';
import type { VenueShow } from '../types/seatmap';

interface ShowDetailsViewProps {
  show: VenueShow;
  initialShowtimeId?: string;
  initialSeatCount: number;
  onBack: () => void;
  onBookSeats: (params: {
    showId: string;
    showtimeId: string;
    seatCount: number;
  }) => void;
}

export function ShowDetailsView({
  show,
  initialShowtimeId,
  initialSeatCount,
  onBack,
  onBookSeats,
}: ShowDetailsViewProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const initialShowtime =
    show.showtimes.find((st) => st.id === initialShowtimeId) ?? show.showtimes[0];

  const [selectedDateISO, setSelectedDateISO] = useState<string>(
    initialShowtime?.dateISO ?? '',
  );
  const [selectedShowtimeId, setSelectedShowtimeId] = useState<string>(
    initialShowtime?.id ?? '',
  );
  const [seatCount, setSeatCount] = useState<number>(
    Math.max(1, Math.min(8, initialSeatCount || 2)),
  );

  const dates = useMemo(() => {
    const map = new Map<string, string>();
    for (const st of show.showtimes) {
      if (!map.has(st.dateISO)) map.set(st.dateISO, st.dateLabel);
    }
    return [...map.entries()].map(([dateISO, dateLabel]) => ({ dateISO, dateLabel }));
  }, [show.showtimes]);

  const activeDateISO = dates.some((d) => d.dateISO === selectedDateISO)
    ? selectedDateISO
    : dates[0]?.dateISO ?? '';

  const showtimesForDate = useMemo(
    () => show.showtimes.filter((st) => st.dateISO === activeDateISO),
    [show.showtimes, activeDateISO],
  );

  const activeShowtime =
    showtimesForDate.find((st) => st.id === selectedShowtimeId) ??
    showtimesForDate[0] ??
    show.showtimes[0];

  const openSeatsCount = useMemo(
    () => show.seats.filter((s) => !s.defaultBooked && !s.defaultBlocked).length,
    [show.seats],
  );

  const handleDateSelect = (dateISO: string) => {
    setSelectedDateISO(dateISO);
    const first = show.showtimes.find((st) => st.dateISO === dateISO);
    if (first) setSelectedShowtimeId(first.id);
  };

  return (
    <div className="flex-1 bg-[#07090E] text-slate-100">
      {/* Atmospheric Backdrop Header */}
      <section className="relative overflow-hidden border-b border-white/[0.08]">
        <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
          {!imgFailed && show.posterUrl ? (
            <img
              src={show.posterUrl}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover object-center opacity-20 blur-2xl scale-110"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#0F172A] via-[#07090E] to-[#111827]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-[#07090E]/75 via-[#07090E]/85 to-[#07090E]" />
        </div>

        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            Back to Browse
          </button>

          <div className="mt-6 grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
            <div className="md:col-span-4 lg:col-span-3">
              <div className="aspect-[3/4] w-full max-w-[260px] rounded-2xl overflow-hidden border border-white/[0.12] bg-[#0E131F] shadow-[0_24px_60px_-15px_rgba(0,0,0,0.85)]">
                {!imgFailed && show.posterUrl ? (
                  <img
                    src={show.posterUrl}
                    alt={`${show.title} poster`}
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover object-center"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col justify-end p-5 bg-gradient-to-br from-blue-950/50 via-[#0E131F] to-[#07090E]">
                    <p className="font-display text-lg font-bold text-white">{show.title}</p>
                  </div>
                )}
              </div>
            </div>

            <div className="md:col-span-8 lg:col-span-9 min-w-0">
              <p className="text-xs font-medium text-blue-400">
                {show.bookingTypeLabel} · {show.genre} · {show.language} · {show.rating}
              </p>
              <h1 className="mt-2 font-display text-3xl sm:text-4xl font-bold tracking-tight text-white text-balance">
                {show.title}
              </h1>
              <p className="mt-2 text-sm text-slate-300 font-medium">{show.subtitle}</p>
              <p className="mt-4 text-sm sm:text-base text-slate-300 leading-relaxed max-w-3xl">
                {show.description}
              </p>

              <dl className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-4 pt-5 border-t border-white/[0.08] text-xs">
                <div>
                  <dt className="text-slate-400">Venue & City</dt>
                  <dd className="mt-1 flex items-center gap-1.5 font-medium text-white">
                    <MapPin className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />
                    <span>{show.venueName} · {show.city}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Runtime & Amenities</dt>
                  <dd className="mt-1 flex items-center gap-1.5 font-medium text-white">
                    <Clock className="w-3.5 h-3.5 text-blue-400 shrink-0" aria-hidden="true" />
                    <span>{show.durationLabel} · {show.amenities.join(' · ')}</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-400">Ticket Tiers</dt>
                  <dd className="mt-1 font-mono tabular-nums font-medium text-white">
                    Standard {formatCurrency(show.standardPrice)} · Premium {formatCurrency(show.premiumPrice)}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </div>
      </section>

      {/* Date, Showtime & Quantity Booking Panel */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
        <div className="bg-[#0E131F] border border-white/[0.1] rounded-2xl p-6 sm:p-8 shadow-[0_20px_50px_-20px_rgba(0,0,0,0.8)]">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-6 border-b border-white/[0.08]">
            <div>
              <h2 className="font-display text-xl font-bold text-white">
                Select Date, Showtime & Seats
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Choose your performance and group size to open the interactive seating map and adjacent-seat finder.
              </p>
            </div>

            <div className="flex items-center border border-white/[0.12] bg-[#07090E] rounded-lg overflow-hidden w-fit">
              <span className="px-3.5 text-xs text-slate-300 whitespace-nowrap">
                Tickets
              </span>
              <button
                type="button"
                aria-label="Decrease ticket count"
                disabled={seatCount <= 1}
                onClick={() => setSeatCount((c) => Math.max(1, c - 1))}
                className="p-2.5 text-slate-200 hover:bg-white/[0.06] disabled:opacity-40 cursor-pointer"
              >
                <Minus className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="px-3 text-sm font-mono tabular-nums font-semibold text-white">
                {seatCount}
              </span>
              <button
                type="button"
                aria-label="Increase ticket count"
                disabled={seatCount >= 8}
                onClick={() => setSeatCount((c) => Math.min(8, c + 1))}
                className="p-2.5 text-slate-200 hover:bg-white/[0.06] disabled:opacity-40 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="mt-6 space-y-6">
            <div>
              <p className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 mb-3">
                <Calendar className="w-3.5 h-3.5 text-blue-400" aria-hidden="true" />
                Performance Date
              </p>
              <div className="flex flex-wrap gap-2.5">
                {dates.map((d) => (
                  <button
                    key={d.dateISO}
                    type="button"
                    onClick={() => handleDateSelect(d.dateISO)}
                    className={`px-4 py-2.5 text-xs sm:text-sm font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                      activeDateISO === d.dateISO
                        ? 'bg-blue-600 border-blue-400 text-white'
                        : 'bg-[#07090E] border-white/[0.12] text-slate-300 hover:text-white hover:border-white/30'
                    }`}
                  >
                    {d.dateLabel}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-slate-300 mb-3">
                Available Showtimes at {show.venueName}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {showtimesForDate.map((st) => {
                  const selected = activeShowtime?.id === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setSelectedShowtimeId(st.id)}
                      className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                        selected
                          ? 'bg-blue-950/40 border-blue-500 text-white shadow-[0_0_20px_rgba(37,99,235,0.2)]'
                          : 'bg-[#07090E] border-white/[0.1] text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-base font-bold text-white">
                          {st.timeLabel}
                        </span>
                        <span className="text-xs text-emerald-400 font-mono tabular-nums">
                          ~{openSeatsCount} seats
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-400">
                        {st.auditoriumName}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {activeShowtime && (
            <div className="mt-8 pt-6 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="text-xs sm:text-sm text-slate-300">
                <span className="font-semibold text-white">{show.title}</span> ·{' '}
                {activeShowtime.dateLabel} at {activeShowtime.timeLabel} ·{' '}
                <span className="font-mono text-white">
                  {seatCount} {seatCount === 1 ? 'Ticket' : 'Tickets'}
                </span>
              </div>

              <button
                type="button"
                onClick={() =>
                  onBookSeats({
                    showId: show.id,
                    showtimeId: activeShowtime.id,
                    seatCount,
                  })
                }
                className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-blue-600 rounded-lg shadow-[0_0_24px_rgba(37,99,235,0.45)] hover:bg-blue-500 active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
              >
                <span>Select Seats</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
