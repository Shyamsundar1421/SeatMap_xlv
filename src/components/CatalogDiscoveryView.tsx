import { RotateCcw, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { BookingType, VenueShow } from '../types/seatmap';
import { ShowCard } from './ShowCard';

interface CatalogDiscoveryViewProps {
  bookingType: BookingType;
  shows: VenueShow[];
  selectedCity: string;
  onChangeCity: (city: string) => void;
  onSelectShow: (showId: string) => void;
}

const SECTION_COPY: Record<
  BookingType,
  { heading: string; description: string }
> = {
  cinema: {
    heading: 'Movies Now Showing',
    description: 'Laser IMAX, Dolby Atmos, and curated 4K restorations with instant group seating.',
  },
  theatre: {
    heading: 'Theatre & Stage Productions',
    description: 'Intimate dramatic stages and repertoire classics with balcony and orchestra views.',
  },
  event: {
    heading: 'Live Seated Events & Concerts',
    description: 'Symphonic performances, acoustic halls, and keynote forums with reserved seating.',
  },
};

export function CatalogDiscoveryView({
  bookingType,
  shows,
  selectedCity,
  onChangeCity,
  onSelectShow,
}: CatalogDiscoveryViewProps) {
  const [query, setQuery] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('all');
  const [selectedLanguage, setSelectedLanguage] = useState('all');

  const typeShows = useMemo(
    () => shows.filter((s) => s.bookingType === bookingType),
    [shows, bookingType],
  );

  const cities = useMemo(
    () => [...new Set(shows.map((s) => s.city))],
    [shows],
  );

  const genres = useMemo(
    () => [...new Set(typeShows.map((s) => s.genre))],
    [typeShows],
  );

  const languages = useMemo(
    () => [...new Set(typeShows.map((s) => s.language))],
    [typeShows],
  );

  const filteredShows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return typeShows.filter((s) => {
      if (selectedCity !== 'all' && s.city !== selectedCity) return false;
      if (selectedGenre !== 'all' && s.genre !== selectedGenre) return false;
      if (selectedLanguage !== 'all' && s.language !== selectedLanguage) return false;
      if (q) {
        const hay = `${s.title} ${s.genre} ${s.venueName} ${s.city} ${s.subtitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [typeShows, query, selectedCity, selectedGenre, selectedLanguage]);

  const hasFilters =
    query.trim().length > 0 ||
    selectedCity !== 'all' ||
    selectedGenre !== 'all' ||
    selectedLanguage !== 'all';

  const resetFilters = () => {
    setQuery('');
    onChangeCity('all');
    setSelectedGenre('all');
    setSelectedLanguage('all');
  };

  const copy = SECTION_COPY[bookingType];

  return (
    <div className="flex-1 bg-[#07090E] text-slate-100">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
        <div className="pb-6 border-b border-white/[0.08] flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
              {copy.heading}
            </h1>
            <p className="mt-1.5 text-sm text-slate-400 max-w-2xl">
              {copy.description}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:items-center gap-2.5">
            <div className="relative">
              <Search
                className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search title or venue..."
                aria-label={`Search ${copy.heading}`}
                className="w-full lg:w-56 pl-9 pr-3 py-2 text-sm bg-[#0E131F] border border-white/[0.12] rounded-lg text-white placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <select
              aria-label="Filter by city"
              value={selectedCity}
              onChange={(e) => onChangeCity(e.target.value)}
              className="px-3 py-2 text-sm bg-[#0E131F] border border-white/[0.12] rounded-lg text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
            >
              <option value="all">All Cities</option>
              {cities.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by genre"
              value={selectedGenre}
              onChange={(e) => setSelectedGenre(e.target.value)}
              className="px-3 py-2 text-sm bg-[#0E131F] border border-white/[0.12] rounded-lg text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
            >
              <option value="all">All Genres</option>
              {genres.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by language"
              value={selectedLanguage}
              onChange={(e) => setSelectedLanguage(e.target.value)}
              className="px-3 py-2 text-sm bg-[#0E131F] border border-white/[0.12] rounded-lg text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
            >
              <option value="all">All Languages</option>
              {languages.map((lang) => (
                <option key={lang} value={lang}>
                  {lang}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredShows.length === 0 ? (
          <div className="mt-10 bg-[#0E131F] border border-white/[0.08] rounded-2xl p-12 text-center">
            <h2 className="font-display text-lg font-semibold text-white">
              No matching shows found
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Try adjusting your city, genre, or search filter to see available seatings.
            </p>
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-500 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredShows.map((show) => (
              <ShowCard
                key={show.id}
                show={show}
                onSelectShow={onSelectShow}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
