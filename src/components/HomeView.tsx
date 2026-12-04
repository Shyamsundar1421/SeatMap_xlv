import { ArrowRight, MapPin, RefreshCw, RotateCcw, Search } from 'lucide-react';
import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { formatCurrency } from '../data/catalog';
import type { AppView, BookingType, VenueShow } from '../types/seatmap';
import { ShowCard } from './ShowCard';

interface HomeViewProps {
  shows: VenueShow[];
  selectedCity: string;
  loadingCatalog: boolean;
  catalogError: string | null;
  onChangeCity: (city: string) => void;
  onRetryCatalog: () => void;
  onNavigateView: (view: AppView) => void;
  onSelectShow: (showId: string) => void;
  onStartBooking: (params: {
    showId: string;
    showtimeId: string;
    seatCount: number;
  }) => void;
}

const HERO_IMAGE = '/src/assets/images/hero_cinema_auditorium_1796367120504.jpg';

const CATEGORIES: Array<{
  type: BookingType;
  view: AppView;
  heading: string;
  cta: string;
}> = [
  { type: 'cinema', view: 'movies', heading: 'Now Showing in Cinemas', cta: 'All Movies' },
  { type: 'theatre', view: 'theatre', heading: 'Theatre & Stage', cta: 'All Theatre' },
  { type: 'event', view: 'events', heading: 'Live Seated Events', cta: 'All Events' },
];

export function HomeView({
  shows,
  selectedCity,
  loadingCatalog,
  catalogError,
  onChangeCity,
  onRetryCatalog,
  onNavigateView,
  onSelectShow,
  onStartBooking,
}: HomeViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [posterImgFailed, setPosterImgFailed] = useState(false);

  const cities = useMemo(
    () => [...new Set(shows.map((s) => s.city))],
    [shows],
  );

  const visibleShows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return shows.filter((s) => {
      if (selectedCity !== 'all' && s.city !== selectedCity) return false;
      if (q) {
        const haystack = `${s.title} ${s.genre} ${s.venueName} ${s.city} ${s.bookingTypeLabel}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [shows, selectedCity, searchQuery]);

  const featuredShow =
    visibleShows.find((s) => s.id === 'cinema-dune-imax') ??
    visibleShows[0] ??
    shows[0] ??
    null;

  const venues = useMemo(() => {
    const map = new Map<
      string,
      {
        venueId: string;
        venueName: string;
        city: string;
        bookingTypeLabel: string;
        amenities: string[];
        primaryShowId: string;
        showtimeCount: number;
      }
    >();
    for (const s of visibleShows) {
      const existing = map.get(s.venueId);
      if (!existing) {
        map.set(s.venueId, {
          venueId: s.venueId,
          venueName: s.venueName,
          city: s.city,
          bookingTypeLabel: s.bookingTypeLabel,
          amenities: s.amenities,
          primaryShowId: s.id,
          showtimeCount: s.showtimes.length,
        });
      } else {
        existing.showtimeCount += s.showtimes.length;
      }
    }
    return [...map.values()];
  }, [visibleShows]);

  const hasActiveFilter = searchQuery.trim().length > 0 || selectedCity !== 'all';

  return (
    <div className="flex-1 bg-[#07090E] text-slate-100">
      {/* Discovery Utility Strip: City + Search */}
      <div className="bg-[#0B0E17] border-b border-white/[0.08]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <div className="relative flex-1 max-w-md min-w-0">
              <Search
                className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search movies, plays, concerts, or venues..."
                aria-label="Search shows and venues"
                className="w-full pl-9 pr-3 py-2 text-sm bg-[#07090E] border border-white/[0.12] rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <MapPin className="w-4 h-4 text-blue-400 hidden sm:block" aria-hidden="true" />
              <select
                aria-label="Select city"
                value={selectedCity}
                onChange={(e) => onChangeCity(e.target.value)}
                className="px-3 py-2 text-xs sm:text-sm bg-[#07090E] border border-white/[0.12] rounded-lg text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
              >
                <option value="all">All Cities</option>
                {cities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.type}
                type="button"
                onClick={() => onNavigateView(cat.view)}
                className="px-3 py-1.5 text-xs font-medium text-slate-300 bg-[#07090E] border border-white/[0.1] rounded-lg hover:text-white hover:border-white/25 whitespace-nowrap cursor-pointer"
              >
                {cat.type === 'cinema' ? 'Movies' : cat.type === 'theatre' ? 'Theatre' : 'Events'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Featured Premiere Hero Banner */}
      <section className="relative overflow-hidden border-b border-white/[0.08]">
        <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
          {!heroImgFailed ? (
            <img
              src={HERO_IMAGE}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              className="w-full h-full object-cover object-center opacity-35 scale-[1.02]"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#0F172A] via-[#07090E] to-[#111827]" />
          )}
          <div className="absolute inset-0 bg-gradient-to-r from-[#07090E] via-[#07090E]/80 to-[#07090E]/55" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#07090E] via-transparent to-[#07090E]/50" />
        </div>

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
          {catalogError ? (
            <div className="p-6 rounded-2xl bg-red-950/40 border border-red-500/40 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-xl font-bold text-white">
                  Unable to load shows
                </h1>
                <p className="mt-1 text-sm text-red-200">{catalogError}</p>
              </div>
              <button
                type="button"
                onClick={onRetryCatalog}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-500 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Retry Loading Catalog
              </button>
            </div>
          ) : loadingCatalog && !featuredShow ? (
            <div className="py-16 text-center text-sm text-slate-400">
              Loading current cinema, theatre, and live event showtimes...
            </div>
          ) : featuredShow ? (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
              className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center"
            >
              <div className="md:col-span-8 min-w-0">
                <p className="text-xs font-medium tracking-wide text-blue-400">
                  Featured Premiere · {featuredShow.genre} · {featuredShow.rating} · {featuredShow.durationLabel}
                </p>
                <h1
                  className="mt-2.5 font-display font-bold tracking-tight text-white text-balance"
                  style={{ fontSize: 'clamp(2.2rem, 4.3vw, 3.6rem)', lineHeight: 1.07 }}
                >
                  {featuredShow.title}
                </h1>
                <p className="mt-3 text-sm sm:text-base text-slate-300 max-w-2xl leading-relaxed">
                  {featuredShow.description}
                </p>
                <p className="mt-4 text-xs sm:text-sm text-slate-300">
                  <span className="font-medium text-white">{featuredShow.venueName}</span> · {featuredShow.city} · Tickets from{' '}
                  <span className="font-mono font-semibold text-white">
                    {formatCurrency(featuredShow.standardPrice)}
                  </span>
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onSelectShow(featuredShow.id)}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-blue-600 rounded-lg shadow-[0_0_24px_rgba(37,99,235,0.45)] hover:bg-blue-500 active:scale-[0.98] transition-all whitespace-nowrap cursor-pointer"
                  >
                    <span>Book Tickets</span>
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </button>

                  {featuredShow.showtimes[0] && (
                    <button
                      type="button"
                      onClick={() =>
                        onStartBooking({
                          showId: featuredShow.id,
                          showtimeId: featuredShow.showtimes[0].id,
                          seatCount: 2,
                        })
                      }
                      className="px-4 py-3 text-sm font-medium text-slate-200 bg-[#0E131F]/90 border border-white/[0.14] rounded-lg hover:text-white hover:border-white/30 whitespace-nowrap cursor-pointer"
                    >
                      Quick Seat Map ({featuredShow.showtimes[0].timeLabel})
                    </button>
                  )}
                </div>
              </div>

              <div className="hidden md:block md:col-span-4 justify-self-end">
                <button
                  type="button"
                  onClick={() => onSelectShow(featuredShow.id)}
                  aria-label={`Open details for ${featuredShow.title}`}
                  className="block w-[220px] lg:w-[250px] aspect-[3/4] rounded-2xl overflow-hidden border border-white/[0.15] bg-[#0E131F] shadow-[0_24px_60px_-15px_rgba(0,0,0,0.85)] hover:border-blue-400/60 transition-colors cursor-pointer"
                >
                  {!posterImgFailed && featuredShow.posterUrl ? (
                    <img
                      src={featuredShow.posterUrl}
                      alt={`${featuredShow.title} poster`}
                      referrerPolicy="no-referrer"
                      onError={() => setPosterImgFailed(true)}
                      className="w-full h-full object-cover object-center"
                    />
                  ) : (
                    <div className="w-full h-full flex items-end p-5 bg-gradient-to-br from-blue-950/50 via-[#0E131F] to-[#07090E]">
                      <span className="font-display font-bold text-white">{featuredShow.title}</span>
                    </div>
                  )}
                </button>
              </div>
            </motion.div>
          ) : null}
        </div>
      </section>

      {/* Catalog Discovery Sections */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-12">
        {visibleShows.length === 0 ? (
          <div className="bg-[#0E131F] border border-white/[0.08] rounded-2xl p-12 text-center">
            <h2 className="font-display text-lg font-semibold text-white">
              No shows match your filters
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Reset your search query or city filter to browse all current cinema, theatre, and live event shows.
            </p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  onChangeCity('all');
                }}
                className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-500 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Show All Locations & Titles
              </button>
            )}
          </div>
        ) : (
          <>
            {CATEGORIES.map((category) => {
              const items = visibleShows.filter((s) => s.bookingType === category.type);
              if (items.length === 0) return null;
              return (
                <section key={category.type} aria-label={category.heading}>
                  <div className="flex items-end justify-between gap-4 mb-5">
                    <div>
                      <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                        {category.heading}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigateView(category.view)}
                      className="inline-flex items-center gap-1 text-xs sm:text-sm font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap cursor-pointer"
                    >
                      <span>{category.cta}</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {items.map((show) => (
                      <ShowCard
                        key={show.id}
                        show={show}
                        onSelectShow={onSelectShow}
                      />
                    ))}
                  </div>
                </section>
              );
            })}

            {/* Popular Venues */}
            {venues.length > 0 && (
              <section aria-label="Popular venues" className="pt-4 border-t border-white/[0.08]">
                <div className="mb-5">
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                    Popular Venues
                  </h2>
                  <p className="mt-1 text-sm text-slate-400">
                    Explore auditoriums and stage halls with live interactive seat maps.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {venues.map((v) => (
                    <button
                      key={v.venueId}
                      type="button"
                      onClick={() => onSelectShow(v.primaryShowId)}
                      className="p-4 sm:p-5 bg-[#0E131F] border border-white/[0.08] rounded-xl text-left hover:border-blue-500/40 transition-colors cursor-pointer flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0">
                        <p className="text-xs text-blue-400 font-medium">
                          {v.bookingTypeLabel} · {v.city}
                        </p>
                        <p className="mt-1 font-display text-base font-bold text-white truncate">
                          {v.venueName}
                        </p>
                        <p className="mt-1 text-xs text-slate-400 truncate">
                          {v.amenities.slice(0, 2).join(' · ')}
                        </p>
                      </div>
                      <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
