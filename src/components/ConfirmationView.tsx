import { CheckCircle2, Printer } from 'lucide-react';
import { formatCurrency } from '../data/catalog';
import type { BookingRecord } from '../types/seatmap';
import { QrMatrix } from './QrMatrix';

interface ConfirmationViewProps {
  booking: BookingRecord;
  onViewBookings: () => void;
  onBookMore: () => void;
}

export function ConfirmationView({
  booking,
  onViewBookings,
  onBookMore,
}: ConfirmationViewProps) {
  return (
    <div className="flex-1 bg-[#090B10] text-slate-100">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
        <div className="bg-[#111622] border border-[#232B3E] rounded-2xl p-6 sm:p-8">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-6 pb-6 border-b border-[#1E2536]">
            <div className="flex items-start gap-3.5">
              <CheckCircle2
                className="w-7 h-7 text-emerald-400 shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs font-medium text-emerald-400">
                  Confirmed & Saved · Reference{' '}
                  <span className="font-mono font-semibold">{booking.bookingRef}</span>
                </p>
                <h1 className="mt-1 font-display text-2xl font-bold text-white">
                  Your seats are locked and booked
                </h1>
                <p className="mt-1.5 text-sm text-slate-300">
                  Issued to <span className="font-medium text-white">{booking.attendeeName}</span> ({booking.attendeeEmail}) ·{' '}
                  {booking.deliveryMethod === 'mobile_qr'
                    ? 'Mobile QR Passes'
                    : 'Box Office Will Call'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 print:hidden shrink-0">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#090B10] border border-[#263044] rounded-lg hover:border-slate-500 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                Print
              </button>
              <button
                type="button"
                onClick={onViewBookings}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-500 cursor-pointer"
              >
                My Bookings
              </button>
            </div>
          </div>

          <div className="mt-6">
            <h2 className="font-display text-sm font-bold text-white">
              Entry Passes ({booking.seats.length})
            </h2>

            <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
              {booking.seats.map((seat) => (
                <div
                  key={seat.id}
                  className="border border-[#232B3E] rounded-xl p-5 bg-[#090B10] flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-xs text-slate-400 truncate">
                      {booking.venueName} · {booking.showtimeLabel}
                    </p>
                    <p className="mt-1 font-display text-base font-bold text-white truncate">
                      {booking.eventTitle}
                    </p>
                    <p className="text-xs text-slate-400 truncate">
                      {booking.auditoriumName}
                    </p>

                    <dl className="mt-3 grid grid-cols-3 gap-3 text-xs">
                      <div>
                        <dt className="text-slate-500">Row</dt>
                        <dd className="mt-0.5 font-mono font-semibold text-white">
                          {seat.rowLabel}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Seat</dt>
                        <dd className="mt-0.5 font-mono font-semibold text-white">
                          {seat.seatNumber}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Tier</dt>
                        <dd className="mt-0.5 capitalize font-semibold text-blue-400">
                          {seat.category}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  <QrMatrix value={`${booking.bookingRef}:${seat.id}`} size={80} />
                </div>
              ))}
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-[#1E2536] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="text-xs text-slate-400 space-y-1">
              <p>
                Payment: <span className="text-slate-200">{booking.paymentSummary}</span>
              </p>
              <p className="font-mono tabular-nums">
                Tickets {formatCurrency(booking.subtotal)} · Booking Fee{' '}
                {formatCurrency(booking.serviceFee)}
              </p>
            </div>

            <div className="flex items-center gap-6">
              <div className="text-right">
                <span className="text-xs text-slate-400 block">Total Paid</span>
                <span className="font-mono tabular-nums text-lg font-bold text-white">
                  {formatCurrency(booking.total)}
                </span>
              </div>
              <button
                type="button"
                onClick={onBookMore}
                className="px-4 py-2.5 text-xs font-semibold text-blue-300 bg-blue-950/50 border border-blue-700/40 rounded-lg hover:bg-blue-900/50 print:hidden cursor-pointer"
              >
                New Booking
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
