import { ArrowRight, MapPin } from 'lucide-react';
import { useState } from 'react';
import { formatCurrency } from '../data/catalog';
import type { VenueShow } from '../types/seatmap';

interface ShowCardProps {
  show: VenueShow;
  onSelectShow: (showId: string) => void;
}

export function ShowCard({ show, onSelectShow }: ShowCardProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <article className="group flex flex-col bg-[#0E131F] border border-white/[0.08] rounded-2xl overflow-hidden hover:border-blue-500/40 transition-colors duration-200 shadow-[0_14px_34px_-18px_rgba(0,0,0,0.85)]">
      <button
        type="button"
        onClick={() => onSelectShow(show.id)}
        aria-label={`View details and book ${show.title} at ${show.venueName}`}
        className="relative aspect-[3/4] w-full overflow-hidden bg-gradient-to-br from-[#131C31] via-[#0B101D] to-[#07090E] text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500"
      >
        {!imgFailed && show.posterUrl ? (
          <img
            src={show.posterUrl}
            alt={`${show.title} poster`}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-center group-hover:scale-[1.03] transition-transform duration-300"
          />
        ) : (
          <div className="w-full h-full flex flex-col justify-end p-5 bg-gradient-to-br from-blue-950/50 via-[#0E131F] to-[#07090E]">
            <span className="text-xs font-mono text-blue-300">{show.bookingTypeLabel}</span>
            <p className="mt-1 font-display text-lg font-bold text-white">{show.title}</p>
          </div>
        )}
        <div
          className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#0E131F] via-[#0E131F]/60 to-transparent pointer-events-none"
          aria-hidden="true"
        />
        <div className="absolute bottom-3 left-3.5 right-3.5 flex items-center justify-between text-[11px] font-mono text-slate-200">
          <span>{show.rating} · {show.durationLabel}</span>
          <span className="text-blue-300 font-semibold">From {formatCurrency(show.standardPrice)}</span>
        </div>
      </button>

      <div className="flex-1 flex flex-col justify-between p-4 sm:p-5">
        <div>
          <p className="text-[11px] font-medium text-blue-400">
            {show.genre} · {show.language}
          </p>
          <h3 className="mt-1 font-display text-base sm:text-lg font-bold text-white leading-snug">
            <button
              type="button"
              onClick={() => onSelectShow(show.id)}
              className="text-left hover:text-blue-300 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
            >
              {show.title}
            </button>
          </h3>
          <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-400">
            <MapPin className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
            <span className="truncate">{show.venueName} · {show.city}</span>
          </p>
        </div>

        <div className="mt-4 pt-3.5 border-t border-white/[0.06] flex items-center justify-between gap-2">
          <span className="text-xs text-slate-400 font-mono tabular-nums">
            {show.showtimes.length} showtimes
          </span>
          <button
            type="button"
            onClick={() => onSelectShow(show.id)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-500 active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <span>Book Tickets</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </article>
  );
}
