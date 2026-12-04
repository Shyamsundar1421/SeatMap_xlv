import {
  AlertTriangle,
  ArrowLeft,
  CreditCard,
  Lock,
  RefreshCw,
  Smartphone,
  Ticket,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { computeOrderTotals, formatCurrency } from '../data/catalog';
import type {
  AccountProfile,
  DeliveryMethod,
  PaymentMethod,
  SeatWithStatus,
  ShowtimeOption,
  VenueShow,
} from '../types/seatmap';
import { createIdempotencyKey } from '../utils/api';
import { HoldCountdown } from './HoldCountdown';

interface CheckoutViewProps {
  show: VenueShow;
  showtime: ShowtimeOption;
  selectedSeats: SeatWithStatus[];
  hasActiveHold: boolean;
  account: AccountProfile;
  sessionHoldExpiresAt: number | null;
  serverTimeOffsetMs: number;
  submitting: boolean;
  reholding: boolean;
  errorMessage: string | null;
  onReholdSeats: () => Promise<void>;
  onBackToBooking: () => void;
  onSubmitCheckout: (payload: {
    attendeeName: string;
    attendeeEmail: string;
    attendeePhone: string;
    deliveryMethod: DeliveryMethod;
    paymentSummary: string;
    idempotencyKey: string;
  }) => Promise<void>;
}

interface FormErrors {
  fullName?: string;
  email?: string;
  cardNumber?: string;
  expiry?: string;
  cvc?: string;
}

export function CheckoutView({
  show,
  showtime,
  selectedSeats,
  hasActiveHold,
  account,
  sessionHoldExpiresAt,
  serverTimeOffsetMs,
  submitting,
  reholding,
  errorMessage,
  onReholdSeats,
  onBackToBooking,
  onSubmitCheckout,
}: CheckoutViewProps) {
  const [fullName, setFullName] = useState(account.name);
  const [email, setEmail] = useState(account.email);
  const [phone, setPhone] = useState(account.phone);
  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod>('mobile_qr');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('card');
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvc, setCvc] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [expiredLocally, setExpiredLocally] = useState<boolean>(false);

  const seatSignature = useMemo(
    () => `${show.id}:${showtime.id}:${selectedSeats.map((s) => s.id).join(',')}`,
    [show.id, showtime.id, selectedSeats],
  );
  const idempotencyKeyRef = useRef<string>(createIdempotencyKey());
  const lastSignatureRef = useRef<string>(seatSignature);
  if (lastSignatureRef.current !== seatSignature) {
    lastSignatureRef.current = seatSignature;
    idempotencyKeyRef.current = createIdempotencyKey();
  }

  useEffect(() => {
    if (!hasActiveHold || !sessionHoldExpiresAt) {
      setExpiredLocally(true);
      return;
    }
    const msLeft = sessionHoldExpiresAt - (Date.now() + serverTimeOffsetMs);
    if (msLeft <= 0) {
      setExpiredLocally(true);
      return;
    }
    setExpiredLocally(false);
    const id = window.setTimeout(() => setExpiredLocally(true), msLeft);
    return () => window.clearTimeout(id);
  }, [hasActiveHold, sessionHoldExpiresAt, serverTimeOffsetMs]);

  const isHoldExpired = !hasActiveHold || !sessionHoldExpiresAt || expiredLocally;
  const totals = computeOrderTotals(selectedSeats);

  const formatCardInput = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 16);
    return digits.replace(/(.{4})/g, '$1 ').trim();
  };

  const formatExpiryInput = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 4);
    if (digits.length >= 3) {
      return `${digits.slice(0, 2)}/${digits.slice(2)}`;
    }
    return digits;
  };

  const validate = (): FormErrors => {
    const next: FormErrors = {};
    if (fullName.trim().length < 2) {
      next.fullName = 'Enter the attendee full name.';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      next.email = 'Enter a valid email address.';
    }
    if (paymentMethod === 'card') {
      const digits = cardNumber.replace(/\s/g, '');
      if (digits.length < 13) {
        next.cardNumber = 'Enter at least 13 digits.';
      }
      if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry)) {
        next.expiry = 'Use MM/YY format.';
      }
      if (!/^\d{3,4}$/.test(cvc)) {
        next.cvc = '3–4 digits.';
      }
    }
    return next;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (selectedSeats.length === 0 || submitting || isHoldExpired) return;

    const nextErrors = validate();
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const last4 = cardNumber.replace(/\D/g, '').slice(-4) || '4242';
    const paymentSummary =
      paymentMethod === 'card'
        ? `Card ending in ${last4}`
        : 'Express Wallet Pass';

    await onSubmitCheckout({
      attendeeName: fullName.trim(),
      attendeeEmail: email.trim(),
      attendeePhone: phone.trim(),
      deliveryMethod,
      paymentSummary,
      idempotencyKey: idempotencyKeyRef.current,
    });
  };

  if (selectedSeats.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#07090E] px-4 py-16">
        <div className="max-w-md w-full bg-[#0E131F] border border-white/[0.1] rounded-xl p-8 text-center">
          <h1 className="font-display text-xl font-bold text-white">
            No held seats in checkout
          </h1>
          <p className="mt-2 text-sm text-slate-400">
            Your temporary seat hold expired or was cleared. Return to the Seat Map to select available seats.
          </p>
          <button
            type="button"
            onClick={onBackToBooking}
            className="mt-6 inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-500 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            Return to Seat Map
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 bg-[#07090E] text-slate-100">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-white/[0.08]">
          <div>
            <button
              type="button"
              onClick={onBackToBooking}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Back to Seat Map
            </button>
            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-white">
              Confirm Booking
            </h1>
          </div>

          {!isHoldExpired && sessionHoldExpiresAt ? (
            <HoldCountdown
              expiresAt={sessionHoldExpiresAt}
              serverTimeOffsetMs={serverTimeOffsetMs}
              variant="badge"
            />
          ) : (
            <div className="flex items-center gap-2 px-3.5 py-2 bg-amber-950/50 border border-amber-500/40 rounded-lg text-xs text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-400" aria-hidden="true" />
              <span>Hold expired — re-lock seats to confirm</span>
            </div>
          )}
        </div>

        {isHoldExpired && (
          <div
            role="alert"
            className="mt-6 bg-amber-950/50 border border-amber-500/50 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <p className="text-xs text-amber-200">
              Your temporary seat hold has expired and those seats were released on the server. Re-lock seats now or return to the seat map.
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={reholding}
                onClick={() => void onReholdSeats()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-amber-400 rounded-lg hover:bg-amber-300 disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${reholding ? 'animate-spin' : ''}`} aria-hidden="true" />
                {reholding ? 'Checking...' : 'Re-lock Seats'}
              </button>
              <button
                type="button"
                onClick={onBackToBooking}
                className="px-3 py-1.5 text-xs font-medium text-amber-200 border border-amber-500/40 rounded-lg hover:bg-amber-900/40 cursor-pointer"
              >
                Seat Map
              </button>
            </div>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mt-6 bg-red-950/50 border border-red-500/50 rounded-xl p-4 text-xs text-red-200"
          >
            {errorMessage}
          </div>
        )}

        <form
          onSubmit={handleSubmit}
          noValidate
          className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
        >
          <div className="lg:col-span-7 space-y-6">
            <section className="bg-[#0E131F] border border-white/[0.1] rounded-xl p-6">
              <h2 className="font-display text-base font-bold text-white">
                01. Attendee Details
              </h2>
              <div className="mt-4 space-y-4">
                <div>
                  <label
                    htmlFor="checkout-name"
                    className="block text-xs font-medium text-slate-300 mb-1.5"
                  >
                    Full Name
                  </label>
                  <input
                    id="checkout-name"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (errors.fullName) setErrors((p) => ({ ...p, fullName: undefined }));
                    }}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#07090E] border border-white/[0.12] rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  {errors.fullName && (
                    <p className="mt-1 text-xs text-red-400">{errors.fullName}</p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="checkout-email"
                      className="block text-xs font-medium text-slate-300 mb-1.5"
                    >
                      Email Address
                    </label>
                    <input
                      id="checkout-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (errors.email) setErrors((p) => ({ ...p, email: undefined }));
                      }}
                      className="w-full px-3.5 py-2.5 text-sm bg-[#07090E] border border-white/[0.12] rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    {errors.email && (
                      <p className="mt-1 text-xs text-red-400">{errors.email}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="checkout-phone"
                      className="block text-xs font-medium text-slate-300 mb-1.5"
                    >
                      Mobile Phone (Optional)
                    </label>
                    <input
                      id="checkout-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="(415) 555-0194"
                      className="w-full px-3.5 py-2.5 text-sm bg-[#07090E] border border-white/[0.12] rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
              </div>
            </section>

            <section className="bg-[#0E131F] border border-white/[0.1] rounded-xl p-6">
              <h2 className="font-display text-base font-bold text-white">
                02. Ticket Delivery
              </h2>
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setDeliveryMethod('mobile_qr')}
                  className={`flex items-start gap-3 p-4 rounded-lg border text-left transition-colors cursor-pointer ${
                    deliveryMethod === 'mobile_qr'
                      ? 'border-blue-500 bg-blue-950/30'
                      : 'border-white/[0.1] bg-[#07090E] hover:border-slate-600'
                  }`}
                >
                  <Smartphone className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold text-white">Mobile QR Pass</p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Instant scannable passes saved to My Bookings
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setDeliveryMethod('will_call')}
                  className={`flex items-start gap-3 p-4 rounded-lg border text-left transition-colors cursor-pointer ${
                    deliveryMethod === 'will_call'
                      ? 'border-blue-500 bg-blue-950/30'
                      : 'border-white/[0.1] bg-[#07090E] hover:border-slate-600'
                  }`}
                >
                  <Ticket className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" aria-hidden="true" />
                  <div>
                    <p className="text-sm font-semibold text-white">Box Office Will Call</p>
                    <p className="mt-0.5 text-xs text-slate-400">
                      Collect printed tickets at venue doors
                    </p>
                  </div>
                </button>
              </div>
            </section>

            <section className="bg-[#0E131F] border border-white/[0.1] rounded-xl p-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold text-white">
                  03. Payment Method
                </h2>
                <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  Atomic server verification
                </span>
              </div>

              <div className="mt-4 flex items-center gap-1 p-1 bg-[#07090E] border border-white/[0.08] rounded-lg w-fit">
                <button
                  type="button"
                  onClick={() => setPaymentMethod('card')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    paymentMethod === 'card'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
                  Credit / Debit Card
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMethod('express')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    paymentMethod === 'express'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Express Wallet
                </button>
              </div>

              {paymentMethod === 'card' ? (
                <div className="mt-5 space-y-4">
                  <div>
                    <label
                      htmlFor="checkout-card"
                      className="block text-xs font-medium text-slate-300 mb-1.5"
                    >
                      Card Number
                    </label>
                    <input
                      id="checkout-card"
                      type="text"
                      inputMode="numeric"
                      value={cardNumber}
                      onChange={(e) => {
                        setCardNumber(formatCardInput(e.target.value));
                        if (errors.cardNumber) setErrors((p) => ({ ...p, cardNumber: undefined }));
                      }}
                      placeholder="4242 4242 4242 4242"
                      className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#07090E] border border-white/[0.12] rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    {errors.cardNumber && (
                      <p className="mt-1 text-xs text-red-400">{errors.cardNumber}</p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="checkout-expiry"
                        className="block text-xs font-medium text-slate-300 mb-1.5"
                      >
                        Expiration (MM/YY)
                      </label>
                      <input
                        id="checkout-expiry"
                        type="text"
                        inputMode="numeric"
                        value={expiry}
                        onChange={(e) => {
                          setExpiry(formatExpiryInput(e.target.value));
                          if (errors.expiry) setErrors((p) => ({ ...p, expiry: undefined }));
                        }}
                        placeholder="08/29"
                        className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#07090E] border border-white/[0.12] rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      {errors.expiry && (
                        <p className="mt-1 text-xs text-red-400">{errors.expiry}</p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="checkout-cvc"
                        className="block text-xs font-medium text-slate-300 mb-1.5"
                      >
                        Security Code
                      </label>
                      <input
                        id="checkout-cvc"
                        type="text"
                        inputMode="numeric"
                        value={cvc}
                        onChange={(e) => {
                          setCvc(e.target.value.replace(/\D/g, '').slice(0, 4));
                          if (errors.cvc) setErrors((p) => ({ ...p, cvc: undefined }));
                        }}
                        placeholder="123"
                        className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#07090E] border border-white/[0.12] rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      {errors.cvc && (
                        <p className="mt-1 text-xs text-red-400">{errors.cvc}</p>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="mt-4 text-xs text-slate-400">
                  Express Wallet completes simulated checkout immediately after verifying your server seat hold.
                </p>
              )}
            </section>
          </div>

          <aside className="lg:col-span-5 bg-[#0E131F] border border-white/[0.1] rounded-xl p-6 lg:sticky lg:top-20">
            <h2 className="font-display text-base font-bold text-white">
              Order Summary
            </h2>
            <p className="mt-1 text-xs text-slate-300">
              {show.title} · {show.venueName}
            </p>
            <p className="text-xs text-slate-400">
              {showtime.dateLabel} · {showtime.timeLabel} · {showtime.auditoriumName}
            </p>

            <ul className="mt-5 divide-y divide-white/[0.08] border-t border-b border-white/[0.08]">
              {selectedSeats.map((seat) => (
                <li
                  key={seat.id}
                  className="py-3 flex items-center justify-between gap-3 text-sm"
                >
                  <div>
                    <p className="font-mono font-semibold text-white">
                      Row {seat.rowLabel} · Seat {seat.seatNumber}
                    </p>
                    <p className="text-xs text-slate-400 capitalize">{seat.category}</p>
                  </div>
                  <span className="font-mono tabular-nums font-semibold text-white">
                    {formatCurrency(seat.price)}
                  </span>
                </li>
              ))}
            </ul>

            <dl className="mt-4 space-y-2 text-xs">
              <div className="flex items-center justify-between text-slate-400">
                <dt>Subtotal ({selectedSeats.length} tickets)</dt>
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
              <div className="pt-3 border-t border-white/[0.08] flex items-center justify-between text-base font-bold text-white">
                <dt>Total</dt>
                <dd className="font-mono tabular-nums">
                  {formatCurrency(totals.total)}
                </dd>
              </div>
            </dl>

            <button
              type="submit"
              disabled={submitting || isHoldExpired}
              className="mt-6 w-full px-4 py-3 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-500 disabled:bg-[#1A2030] disabled:text-slate-500 disabled:cursor-not-allowed cursor-pointer"
            >
              {submitting
                ? 'Validating & Confirming...'
                : isHoldExpired
                  ? 'Re-lock Seats Above to Confirm'
                  : `Confirm Booking (${formatCurrency(totals.total)})`}
            </button>
          </aside>
        </form>
      </div>
    </div>
  );
}
