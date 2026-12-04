import { Check, RefreshCw, User } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { AccountProfile } from '../types/seatmap';
import { createSessionId } from '../utils/api';

interface AccountViewProps {
  profile: AccountProfile;
  onSaveProfile: (next: AccountProfile) => void;
  onGoToBooking: () => void;
}

export function AccountView({
  profile,
  onSaveProfile,
  onGoToBooking,
}: AccountViewProps) {
  const [name, setName] = useState(profile.name);
  const [email, setEmail] = useState(profile.email);
  const [phone, setPhone] = useState(profile.phone);
  const [savedFlag, setSavedFlag] = useState(false);

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    onSaveProfile({
      ...profile,
      name: name.trim() || 'Alex Rivera',
      email: email.trim() || 'alex.rivera@example.com',
      phone: phone.trim(),
    });
    setSavedFlag(true);
    window.setTimeout(() => setSavedFlag(false), 2500);
  };

  const handleNewSession = () => {
    const nextSessionId = createSessionId();
    onSaveProfile({
      sessionId: nextSessionId,
      name: name.trim() || profile.name,
      email: email.trim() || profile.email,
      phone: phone.trim(),
    });
    setSavedFlag(true);
    window.setTimeout(() => setSavedFlag(false), 2500);
  };

  return (
    <div className="flex-1 bg-[#07090E] text-slate-100">
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10">
        <div className="pb-6 border-b border-white/[0.08]">
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Profile & Guest Session
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Save attendee checkout details locally and manage the active session identifier used to isolate temporary holds and reservations.
          </p>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-6">
          <form
            onSubmit={handleSave}
            className="bg-[#0E131F] border border-white/[0.1] rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-white font-display">
              <User className="w-4 h-4 text-blue-400" aria-hidden="true" />
              Attendee Details
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="acct-name"
                  className="block text-xs font-medium text-slate-300 mb-1.5"
                >
                  Full Name
                </label>
                <input
                  id="acct-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#07090E] border border-white/[0.12] rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label
                  htmlFor="acct-email"
                  className="block text-xs font-medium text-slate-300 mb-1.5"
                >
                  Email Address
                </label>
                <input
                  id="acct-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#07090E] border border-white/[0.12] rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="acct-phone"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Mobile Phone
              </label>
              <input
                id="acct-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(415) 555-0194"
                className="w-full px-3.5 py-2.5 text-sm bg-[#07090E] border border-white/[0.12] rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-500 cursor-pointer"
              >
                {savedFlag ? (
                  <>
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    Saved
                  </>
                ) : (
                  'Save Profile'
                )}
              </button>

              <button
                type="button"
                onClick={onGoToBooking}
                className="text-xs font-medium text-blue-400 hover:underline cursor-pointer"
              >
                Return to Seat Map
              </button>
            </div>
          </form>

          <section className="bg-[#0E131F] border border-white/[0.1] rounded-xl p-6">
            <h2 className="font-display text-sm font-bold text-white">
              Active Booking Session
            </h2>
            <p className="mt-1 text-xs text-slate-400 leading-relaxed">
              SeatMap uses a browser-scoped session ID rather than password login. Reservations and temporary holds are filtered by this session ID on the server. Switching to a new session lets you test how concurrent customers see held and booked seats.
            </p>

            <div className="mt-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 bg-[#07090E] border border-white/[0.08] rounded-lg">
              <code className="font-mono text-xs text-blue-300 break-all">
                {profile.sessionId}
              </code>
              <button
                type="button"
                onClick={handleNewSession}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#182032] border border-[#2A344B] rounded-md hover:bg-[#1F2940] cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Switch Session
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
