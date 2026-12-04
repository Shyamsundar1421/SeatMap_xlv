import { ArrowRight, Keyboard, Lock, ShieldCheck, Sparkles } from 'lucide-react';
import type { InfoSection } from '../types/seatmap';

interface InfoViewProps {
  section: InfoSection;
  onChangeSection: (section: InfoSection) => void;
  onStartBooking: () => void;
}

const TABS: Array<{ id: InfoSection; label: string }> = [
  { id: 'help', label: 'Help & Controls' },
  { id: 'about', label: 'About SeatMap' },
  { id: 'contact', label: 'Contact' },
  { id: 'terms', label: 'Terms' },
  { id: 'privacy', label: 'Privacy' },
];

export function InfoView({
  section,
  onChangeSection,
  onStartBooking,
}: InfoViewProps) {
  return (
    <div className="flex-1 bg-[#07090E] text-slate-100">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
        <div className="pb-6 border-b border-white/[0.08] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-white">
              {TABS.find((t) => t.id === section)?.label ?? 'Information'}
            </h1>
            <p className="mt-1 text-sm text-slate-400">
              Seat selection guide, booking policies, and session details.
            </p>
          </div>
          <button
            type="button"
            onClick={onStartBooking}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-500 cursor-pointer shrink-0"
          >
            Browse Seat Map
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-6 flex flex-wrap gap-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onChangeSection(t.id)}
              className={`px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                section === t.id
                  ? 'bg-blue-600 border-blue-500 text-white'
                  : 'bg-[#0E131F] border-white/[0.1] text-slate-300 hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {section === 'help' && (
          <div className="mt-8 grid grid-cols-1 md:grid-cols-2 gap-6">
            <section className="bg-[#0E131F] border border-white/[0.1] rounded-xl p-6">
              <h2 className="inline-flex items-center gap-2 font-display text-base font-bold text-white">
                <Sparkles className="w-4 h-4 text-blue-400" aria-hidden="true" />
                Adjacent Group Matching
              </h2>
              <ul className="mt-4 space-y-2.5 text-xs sm:text-sm text-slate-300 leading-relaxed">
                <li>Finds contiguous seats in the same row segment without crossing aisles or booked seats.</li>
                <li>Ranks options based on your viewing preference (Center, Front, or Back) and seat tier.</li>
                <li>Offers non-overlapping alternatives or best split seating when an entire group cannot sit in one block.</li>
              </ul>
            </section>

            <section className="bg-[#0E131F] border border-white/[0.1] rounded-xl p-6">
              <h2 className="inline-flex items-center gap-2 font-display text-base font-bold text-white">
                <ShieldCheck className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                Double-Booking Protection
              </h2>
              <ul className="mt-4 space-y-2.5 text-xs sm:text-sm text-slate-300 leading-relaxed">
                <li>Selecting seats reserves them on the server under an expiring 5-minute temporary hold.</li>
                <li>Confirming checkout validates the active hold inside an immediate SQLite transaction before issuing passes.</li>
                <li>Cancelling a booking releases seats atomically back into open inventory.</li>
              </ul>
            </section>

            <section className="bg-[#0E131F] border border-white/[0.1] rounded-xl p-6">
              <h2 className="inline-flex items-center gap-2 font-display text-base font-bold text-white">
                <Keyboard className="w-4 h-4 text-sky-400" aria-hidden="true" />
                Keyboard Navigation
              </h2>
              <dl className="mt-4 space-y-2.5 text-xs sm:text-sm">
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-slate-300">Move across seats</dt>
                  <dd className="font-mono text-xs px-2 py-1 bg-[#07090E] border border-white/[0.1] rounded text-slate-200">
                    Arrow Keys
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-slate-300">Jump to row start / end</dt>
                  <dd className="font-mono text-xs px-2 py-1 bg-[#07090E] border border-white/[0.1] rounded text-slate-200">
                    Home / End
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-slate-300">Select or release seat</dt>
                  <dd className="font-mono text-xs px-2 py-1 bg-[#07090E] border border-white/[0.1] rounded text-slate-200">
                    Enter / Space
                  </dd>
                </div>
              </dl>
            </section>

            <section className="bg-[#0E131F] border border-white/[0.1] rounded-xl p-6">
              <h2 className="inline-flex items-center gap-2 font-display text-base font-bold text-white">
                <Lock className="w-4 h-4 text-amber-400" aria-hidden="true" />
                Testing Multi-User Holds
              </h2>
              <p className="mt-4 text-xs sm:text-sm text-slate-300 leading-relaxed">
                Open Profile / Sign In to switch your browser session identifier, or open SeatMap in another browser window. Seats held in the first session appear amber (Held) to the second session and cannot be double-booked.
              </p>
            </section>
          </div>
        )}

        {section === 'about' && (
          <div className="mt-8 bg-[#0E131F] border border-white/[0.1] rounded-xl p-6 sm:p-8 space-y-4 text-sm text-slate-300 leading-relaxed">
            <h2 className="font-display text-lg font-bold text-white">
              About SeatMap
            </h2>
            <p>
              SeatMap is a consumer cinema, theatre, and live event ticketing marketplace built around precision adjacent-group seat finding and atomic seat reservations.
            </p>
            <p>
              All shows, auditoriums, and showtimes shown here are part of a curated showcase catalog backed by a live local SQLite database so holds, confirmed passes, and cancellations persist reliably across refreshes.
            </p>
          </div>
        )}

        {section === 'contact' && (
          <div className="mt-8 bg-[#0E131F] border border-white/[0.1] rounded-xl p-6 sm:p-8 space-y-4 text-sm text-slate-300 leading-relaxed">
            <h2 className="font-display text-lg font-bold text-white">
              Box Office & Support
            </h2>
            <p>
              Need help with an existing booking reference or accessible seating arrangements? Reach our venue desk prior to showtime.
            </p>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 text-xs sm:text-sm">
              <div className="p-4 bg-[#07090E] border border-white/[0.08] rounded-lg">
                <dt className="text-slate-400">Box Office Email</dt>
                <dd className="mt-1 font-mono text-white">support@seatmap.local</dd>
              </div>
              <div className="p-4 bg-[#07090E] border border-white/[0.08] rounded-lg">
                <dt className="text-slate-400">Accessibility Desk</dt>
                <dd className="mt-1 font-mono text-white">Mon–Sun · 9:00 AM – 10:00 PM</dd>
              </div>
            </dl>
          </div>
        )}

        {section === 'terms' && (
          <div className="mt-8 bg-[#0E131F] border border-white/[0.1] rounded-xl p-6 sm:p-8 space-y-4 text-sm text-slate-300 leading-relaxed">
            <h2 className="font-display text-lg font-bold text-white">
              Booking Terms
            </h2>
            <ul className="list-disc pl-5 space-y-2">
              <li>Temporary seat holds remain reserved for 5 minutes while completing checkout.</li>
              <li>Unconfirmed holds expire automatically and return seats to general availability.</li>
              <li>Ticket prices and service fees (8%) are calculated authoritatively on the server at confirmation time.</li>
              <li>Confirmed bookings can be cancelled from My Bookings to release seats back into inventory.</li>
            </ul>
          </div>
        )}

        {section === 'privacy' && (
          <div className="mt-8 bg-[#0E131F] border border-white/[0.1] rounded-xl p-6 sm:p-8 space-y-4 text-sm text-slate-300 leading-relaxed">
            <h2 className="font-display text-lg font-bold text-white">
              Privacy & Data Handling
            </h2>
            <p>
              Attendee details entered during checkout are stored solely in the local application SQLite database alongside your booking reference and scoped to your browser session identifier.
            </p>
            <p>
              No full payment card numbers or security codes are transmitted to payment networks or stored in SeatMap database records—only a redacted summary label (such as the final 4 digits) is saved for pass receipts.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
