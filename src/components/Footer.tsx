import type { AppView, InfoSection } from '../types/seatmap';

interface FooterProps {
  onNavigateView: (view: AppView) => void;
  onNavigateInfo: (section: InfoSection) => void;
}

const INFO_LINKS: Array<{ id: InfoSection; label: string }> = [
  { id: 'about', label: 'About' },
  { id: 'help', label: 'Help' },
  { id: 'contact', label: 'Contact' },
  { id: 'terms', label: 'Terms' },
  { id: 'privacy', label: 'Privacy' },
];

export function Footer({ onNavigateView, onNavigateInfo }: FooterProps) {
  return (
    <footer className="bg-[#06080D] border-t border-white/[0.08] text-slate-400 print:hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
        <div>
          <a
            href="#home"
            onClick={(e) => {
              e.preventDefault();
              onNavigateView('home');
            }}
            className="font-display text-base font-bold text-white tracking-tight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded"
          >
            SeatMap
          </a>
          <p className="mt-1 text-xs text-slate-500">
            Curated showcase catalog · Real SQLite seat holds and confirmed reservations
          </p>
        </div>

        <nav aria-label="Footer navigation" className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
          <button
            type="button"
            onClick={() => onNavigateView('movies')}
            className="text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            Movies
          </button>
          <button
            type="button"
            onClick={() => onNavigateView('theatre')}
            className="text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            Theatre
          </button>
          <button
            type="button"
            onClick={() => onNavigateView('events')}
            className="text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            Events
          </button>
          {INFO_LINKS.map((link) => (
            <button
              key={link.id}
              type="button"
              onClick={() => onNavigateInfo(link.id)}
              className="text-slate-400 hover:text-white transition-colors cursor-pointer"
            >
              {link.label}
            </button>
          ))}
        </nav>
      </div>
    </footer>
  );
}
