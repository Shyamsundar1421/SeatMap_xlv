/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MotionConfig } from 'motion/react';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Footer } from './components/Footer';
import { HomeView } from './components/HomeView';
import { TopBar } from './components/TopBar';
import type {
  AccountProfile,
  AppView,
  BookingRecord,
  DeliveryMethod,
  InfoSection,
  SeatWithStatus,
  VenueShow,
} from './types/seatmap';
import {
  ApiConflictError,
  cancelBookingOnServer,
  confirmBookingOnServer,
  fetchBookingsFromServer,
  fetchCatalogFromServer,
  fetchShowtimeInventory,
  holdSeatsOnServer,
  loadAccountProfile,
  loadPersistedNavState,
  releaseHoldsOnServer,
  saveAccountProfile,
  savePersistedNavState,
} from './utils/api';

const CatalogDiscoveryView = lazy(() =>
  import('./components/CatalogDiscoveryView').then((m) => ({
    default: m.CatalogDiscoveryView,
  })),
);
const ShowDetailsView = lazy(() =>
  import('./components/ShowDetailsView').then((m) => ({
    default: m.ShowDetailsView,
  })),
);
const BookingPage = lazy(() =>
  import('./components/BookingPage').then((m) => ({
    default: m.BookingPage,
  })),
);
const CheckoutView = lazy(() =>
  import('./components/CheckoutView').then((m) => ({
    default: m.CheckoutView,
  })),
);
const ConfirmationView = lazy(() =>
  import('./components/ConfirmationView').then((m) => ({
    default: m.ConfirmationView,
  })),
);
const BookingsView = lazy(() =>
  import('./components/BookingsView').then((m) => ({
    default: m.BookingsView,
  })),
);
const AccountView = lazy(() =>
  import('./components/AccountView').then((m) => ({
    default: m.AccountView,
  })),
);
const InfoView = lazy(() =>
  import('./components/InfoView').then((m) => ({
    default: m.InfoView,
  })),
);

function getSafeInitialView(rawView?: AppView): AppView {
  if (
    rawView === 'movies' ||
    rawView === 'theatre' ||
    rawView === 'events' ||
    rawView === 'details' ||
    rawView === 'booking' ||
    rawView === 'bookings' ||
    rawView === 'account' ||
    rawView === 'info'
  ) {
    return rawView;
  }
  return 'home';
}

export default function App() {
  const initialNav = useMemo(() => loadPersistedNavState(), []);

  const [activeView, setActiveView] = useState<AppView>(() =>
    getSafeInitialView(initialNav.view),
  );
  const [returnView, setReturnView] = useState<AppView>('home');
  const [infoSection, setInfoSection] = useState<InfoSection>('help');
  const [selectedCity, setSelectedCity] = useState<string>(
    initialNav.selectedCity || 'all',
  );

  const [account, setAccount] = useState<AccountProfile>(() =>
    loadAccountProfile(),
  );

  const [shows, setShows] = useState<VenueShow[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [activeShowId, setActiveShowId] = useState<string>(
    initialNav.showId || '',
  );
  const [activeShowtimeId, setActiveShowtimeId] = useState<string>(
    initialNav.showtimeId || '',
  );
  const [requestedCount, setRequestedCount] = useState<number>(
    typeof initialNav.seatCount === 'number' &&
      initialNav.seatCount >= 1 &&
      initialNav.seatCount <= 8
      ? initialNav.seatCount
      : 4,
  );

  const [seats, setSeats] = useState<SeatWithStatus[]>([]);
  const [checkoutSeatBackup, setCheckoutSeatBackup] = useState<SeatWithStatus[]>([]);
  const [sessionHoldExpiresAt, setSessionHoldExpiresAt] = useState<number | null>(null);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState<number>(0);

  const [loadingInventory, setLoadingInventory] = useState(false);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [syncingHold, setSyncingHold] = useState(false);
  const [submittingCheckout, setSubmittingCheckout] = useState(false);
  const [conflictNotice, setConflictNotice] = useState<string | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [bookingsError, setBookingsError] = useState<string | null>(null);
  const [latestBooking, setLatestBooking] = useState<BookingRecord | null>(null);

  const activeShow = useMemo(
    () => shows.find((s) => s.id === activeShowId) ?? shows[0] ?? null,
    [shows, activeShowId],
  );

  const activeShowtime = useMemo(() => {
    if (!activeShow) return null;
    return (
      activeShow.showtimes.find((st) => st.id === activeShowtimeId) ??
      activeShow.showtimes[0] ??
      null
    );
  }, [activeShow, activeShowtimeId]);

  const selectedSeats = useMemo(
    () => seats.filter((s) => s.status === 'selected'),
    [seats],
  );

  useEffect(() => {
    savePersistedNavState({
      view: activeView,
      showId: activeShowId,
      showtimeId: activeShowtimeId,
      seatCount: requestedCount,
      selectedCity,
    });
  }, [activeView, activeShowId, activeShowtimeId, requestedCount, selectedCity]);

  const syncServerClock = (serverTimeMs?: number) => {
    if (typeof serverTimeMs === 'number') {
      setServerTimeOffsetMs(serverTimeMs - Date.now());
    }
  };

  const refreshCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError(null);
    try {
      const data = await fetchCatalogFromServer();
      setShows(data.shows);
      if (data.shows.length > 0) {
        setActiveShowId((prev) =>
          data.shows.some((s) => s.id === prev) ? prev : data.shows[0].id,
        );
        setActiveShowtimeId((prev) => {
          const targetShow =
            data.shows.find((s) => s.id === activeShowId) ?? data.shows[0];
          return targetShow.showtimes.some((st) => st.id === prev)
            ? prev
            : targetShow.showtimes[0].id;
        });
      }
    } catch (err) {
      setCatalogError(
        err instanceof Error
          ? err.message
          : 'Unable to reach the SeatMap booking server.',
      );
    } finally {
      setLoadingCatalog(false);
    }
  }, [activeShowId]);

  const refreshInventory = useCallback(
    async (
      showId = activeShow?.id ?? '',
      showtimeId = activeShowtime?.id ?? '',
      sessionId = account.sessionId,
    ) => {
      if (!showId || !showtimeId) return;
      setLoadingInventory(true);
      setInventoryError(null);
      try {
        const res = await fetchShowtimeInventory(showId, showtimeId, sessionId);
        setSeats(res.seats);
        setSessionHoldExpiresAt(res.sessionHoldExpiresAt);
        syncServerClock(res.serverTimeMs);
      } catch (err) {
        setInventoryError(
          err instanceof Error
            ? err.message
            : 'Network error while refreshing seat availability.',
        );
      } finally {
        setLoadingInventory(false);
      }
    },
    [activeShow?.id, activeShowtime?.id, account.sessionId],
  );

  const refreshBookings = useCallback(async () => {
    setLoadingBookings(true);
    setBookingsError(null);
    try {
      const list = await fetchBookingsFromServer(account.sessionId);
      setBookings(list);
    } catch (err) {
      setBookingsError(
        err instanceof Error ? err.message : 'Unable to load bookings from server.',
      );
    } finally {
      setLoadingBookings(false);
    }
  }, [account.sessionId]);

  useEffect(() => {
    void refreshCatalog();
  }, [refreshCatalog]);

  useEffect(() => {
    void refreshBookings();
  }, [refreshBookings]);

  useEffect(() => {
    if (!activeShow || !activeShowtime) return;
    void refreshInventory(activeShow.id, activeShowtime.id, account.sessionId);
  }, [activeShow?.id, activeShowtime?.id, account.sessionId, refreshInventory]);

  // Periodically poll inventory while on booking page so holds/bookings from other sessions appear live
  useEffect(() => {
    if (activeView !== 'booking' || !activeShow || !activeShowtime) return;
    const id = window.setInterval(() => {
      void refreshInventory(activeShow.id, activeShowtime.id, account.sessionId);
    }, 8000);
    return () => window.clearInterval(id);
  }, [
    activeView,
    activeShow?.id,
    activeShowtime?.id,
    account.sessionId,
    refreshInventory,
  ]);

  // Keep a backup of selected seats while in checkout so user can re-lock if their hold expires
  useEffect(() => {
    if (activeView === 'checkout' && selectedSeats.length > 0) {
      setCheckoutSeatBackup(selectedSeats);
    } else if (activeView !== 'checkout') {
      setCheckoutSeatBackup([]);
    }
  }, [activeView, selectedSeats]);

  // Auto-refresh inventory right when an active hold timer expires
  const expiryHandledForRef = useRef<number | null>(null);
  useEffect(() => {
    if (!sessionHoldExpiresAt) {
      expiryHandledForRef.current = null;
      return;
    }
    const msRemaining = Math.max(
      0,
      sessionHoldExpiresAt - (Date.now() + serverTimeOffsetMs),
    );
    const timer = window.setTimeout(() => {
      if (expiryHandledForRef.current === sessionHoldExpiresAt) return;
      expiryHandledForRef.current = sessionHoldExpiresAt;
      if (activeView === 'booking') {
        setConflictNotice(
          'Your temporary 5-minute seat hold expired and those seats were released. Select seats again to create a fresh hold.',
        );
      } else if (activeView === 'checkout') {
        setCheckoutError(
          'Your temporary 5-minute seat hold expired before confirmation. Re-lock seats below or return to the seat map.',
        );
      }
      void refreshInventory();
    }, msRemaining + 250);
    return () => window.clearTimeout(timer);
  }, [sessionHoldExpiresAt, serverTimeOffsetMs, activeView, refreshInventory]);

  const navigateTo = (nextView: AppView) => {
    setActiveView(nextView);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenShowDetails = (showId: string) => {
    if (
      activeView === 'home' ||
      activeView === 'movies' ||
      activeView === 'theatre' ||
      activeView === 'events'
    ) {
      setReturnView(activeView);
    }
    const targetShow = shows.find((s) => s.id === showId);
    setActiveShowId(showId);
    if (targetShow?.showtimes[0]) {
      setActiveShowtimeId(targetShow.showtimes[0].id);
    }
    navigateTo('details');
  };

  const handleStartBooking = (params: {
    showId: string;
    showtimeId: string;
    seatCount: number;
  }) => {
    setConflictNotice(null);
    setCheckoutError(null);
    setInventoryError(null);
    setActiveShowId(params.showId);
    setActiveShowtimeId(params.showtimeId);
    setRequestedCount(params.seatCount);
    navigateTo('booking');
  };

  const handleChangeShowtime = (showId: string, showtimeId: string) => {
    setConflictNotice(null);
    setCheckoutError(null);
    setInventoryError(null);
    setActiveShowId(showId);
    setActiveShowtimeId(showtimeId);
  };

  const handleApplyHoldSeatIds = async (seatIds: string[]) => {
    if (!activeShow || !activeShowtime) return;
    setSyncingHold(true);
    setConflictNotice(null);
    setInventoryError(null);
    setCheckoutError(null);
    try {
      if (seatIds.length === 0) {
        const res = await releaseHoldsOnServer({
          eventId: activeShow.id,
          showtimeId: activeShowtime.id,
          sessionId: account.sessionId,
        });
        setSeats(res.seats);
        setSessionHoldExpiresAt(null);
        syncServerClock(res.serverTimeMs);
      } else {
        const res = await holdSeatsOnServer({
          eventId: activeShow.id,
          showtimeId: activeShowtime.id,
          sessionId: account.sessionId,
          seatIds,
        });
        setSeats(res.seats);
        setSessionHoldExpiresAt(res.expiresAt);
        syncServerClock(res.serverTimeMs);
      }
    } catch (err) {
      if (err instanceof ApiConflictError) {
        if (err.seats.length > 0) setSeats(err.seats);
        setSessionHoldExpiresAt(err.sessionHoldExpiresAt);
        syncServerClock(err.serverTimeMs);
        const msg = `${err.message} Availability has been refreshed—choose an alternative below.`;
        setConflictNotice(msg);
        if (activeView === 'checkout') {
          setCheckoutError(msg);
        }
      } else if (err instanceof Error) {
        setInventoryError(err.message);
        if (activeView === 'checkout') {
          setCheckoutError(err.message);
        }
      }
    } finally {
      setSyncingHold(false);
    }
  };

  const handleSubmitCheckout = async (payload: {
    attendeeName: string;
    attendeeEmail: string;
    attendeePhone: string;
    deliveryMethod: DeliveryMethod;
    paymentSummary: string;
    idempotencyKey: string;
  }) => {
    if (!activeShow || !activeShowtime) return;
    setSubmittingCheckout(true);
    setCheckoutError(null);
    try {
      const res = await confirmBookingOnServer({
        eventId: activeShow.id,
        showtimeId: activeShowtime.id,
        sessionId: account.sessionId,
        seatIds: selectedSeats.map((s) => s.id),
        attendeeName: payload.attendeeName,
        attendeeEmail: payload.attendeeEmail,
        attendeePhone: payload.attendeePhone,
        deliveryMethod: payload.deliveryMethod,
        paymentSummary: payload.paymentSummary,
        idempotencyKey: payload.idempotencyKey,
      });

      setSeats(res.seats);
      setSessionHoldExpiresAt(null);
      setCheckoutSeatBackup([]);
      setLatestBooking(res.booking);
      setBookings((prev) =>
        prev.some((b) => b.bookingRef === res.booking.bookingRef)
          ? prev
          : [res.booking, ...prev],
      );
      navigateTo('confirmation');
    } catch (err) {
      if (err instanceof ApiConflictError) {
        if (err.seats.length > 0) setSeats(err.seats);
        setSessionHoldExpiresAt(err.sessionHoldExpiresAt);
        syncServerClock(err.serverTimeMs);

        if (err.code === 'HOLD_EXPIRED' || err.code === 'HOLD_REQUIRED') {
          setCheckoutError(err.message);
        } else {
          setConflictNotice(
            `${err.message} Availability has been refreshed. Select an alternative group below to continue.`,
          );
          navigateTo('booking');
        }
      } else if (err instanceof Error) {
        setCheckoutError(err.message);
      }
    } finally {
      setSubmittingCheckout(false);
    }
  };

  const handleCancelBooking = async (bookingRef: string) => {
    await cancelBookingOnServer(bookingRef, account.sessionId);
    await refreshBookings();
    await refreshInventory();
  };

  const handleSaveAccountProfile = (next: AccountProfile) => {
    saveAccountProfile(next);
    setAccount(next);
  };

  const handlePrimaryHeaderAction = () => {
    if (selectedSeats.length > 0 && activeView !== 'checkout') {
      navigateTo('checkout');
      return;
    }
    navigateTo('booking');
  };

  const activeBookingsCount = useMemo(
    () => bookings.filter((b) => b.status === 'CONFIRMED').length,
    [bookings],
  );

  const checkoutDisplaySeats =
    selectedSeats.length > 0 ? selectedSeats : checkoutSeatBackup;

  const viewFallback = (
    <div className="flex-1 flex items-center justify-center bg-[#07090E] py-16">
      <p className="text-sm text-slate-400">Loading view...</p>
    </div>
  );

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex flex-col bg-[#07090E] text-slate-100">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:bg-blue-600 focus:text-white focus:rounded-lg focus:text-xs focus:font-semibold"
        >
          Skip to main content
        </a>

        <TopBar
          activeView={activeView}
          bookingsCount={activeBookingsCount}
          selectedSeatsCount={selectedSeats.length}
          accountName={account.name}
          onNavigate={navigateTo}
          onPrimaryAction={handlePrimaryHeaderAction}
        />

        <main id="main-content" className="flex-1 flex flex-col min-h-0">
          <Suspense fallback={viewFallback}>
            {activeView === 'home' && (
              <HomeView
                shows={shows}
                selectedCity={selectedCity}
                loadingCatalog={loadingCatalog}
                catalogError={catalogError}
                onChangeCity={setSelectedCity}
                onRetryCatalog={() => void refreshCatalog()}
                onNavigateView={navigateTo}
                onSelectShow={handleOpenShowDetails}
                onStartBooking={handleStartBooking}
              />
            )}

            {(activeView === 'movies' ||
              activeView === 'theatre' ||
              activeView === 'events') && (
              <CatalogDiscoveryView
                bookingType={
                  activeView === 'movies'
                    ? 'cinema'
                    : activeView === 'theatre'
                      ? 'theatre'
                      : 'event'
                }
                shows={shows}
                selectedCity={selectedCity}
                onChangeCity={setSelectedCity}
                onSelectShow={handleOpenShowDetails}
              />
            )}

            {activeView === 'details' && activeShow && (
              <ShowDetailsView
                show={activeShow}
                initialShowtimeId={activeShowtime?.id}
                initialSeatCount={requestedCount}
                onBack={() => navigateTo(returnView)}
                onBookSeats={handleStartBooking}
              />
            )}

            {activeView === 'booking' &&
              (activeShow && activeShowtime ? (
                <BookingPage
                  shows={shows}
                  activeShow={activeShow}
                  activeShowtime={activeShowtime}
                  seats={seats}
                  requestedCount={requestedCount}
                  sessionHoldExpiresAt={sessionHoldExpiresAt}
                  serverTimeOffsetMs={serverTimeOffsetMs}
                  loading={loadingInventory}
                  inventoryError={inventoryError}
                  syncingHold={syncingHold}
                  conflictNotice={conflictNotice}
                  onDismissConflict={() => setConflictNotice(null)}
                  onChangeShowtime={handleChangeShowtime}
                  onChangeRequestedCount={setRequestedCount}
                  onApplyHoldSeatIds={handleApplyHoldSeatIds}
                  onRefreshInventory={() => refreshInventory()}
                  onBackToDetails={() => navigateTo('details')}
                  onContinueToCheckout={() => {
                    setCheckoutError(null);
                    navigateTo('checkout');
                  }}
                />
              ) : (
                <div className="flex-1 flex items-center justify-center px-4 py-16">
                  <div className="max-w-md w-full bg-[#0E131F] border border-white/[0.1] rounded-2xl p-8 text-center">
                    <p className="text-sm text-slate-300">
                      {catalogError ?? 'Loading live venue and showtime catalog...'}
                    </p>
                    {catalogError && (
                      <button
                        type="button"
                        onClick={() => void refreshCatalog()}
                        className="mt-4 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-500 cursor-pointer"
                      >
                        Retry Loading Shows
                      </button>
                    )}
                  </div>
                </div>
              ))}

            {activeView === 'checkout' && activeShow && activeShowtime && (
              <CheckoutView
                show={activeShow}
                showtime={activeShowtime}
                selectedSeats={checkoutDisplaySeats}
                hasActiveHold={selectedSeats.length > 0 && Boolean(sessionHoldExpiresAt)}
                account={account}
                sessionHoldExpiresAt={sessionHoldExpiresAt}
                serverTimeOffsetMs={serverTimeOffsetMs}
                submitting={submittingCheckout}
                reholding={syncingHold}
                errorMessage={checkoutError}
                onReholdSeats={() =>
                  handleApplyHoldSeatIds(checkoutDisplaySeats.map((s) => s.id))
                }
                onBackToBooking={() => {
                  setCheckoutError(null);
                  navigateTo('booking');
                }}
                onSubmitCheckout={handleSubmitCheckout}
              />
            )}

            {activeView === 'confirmation' && latestBooking && (
              <ConfirmationView
                booking={latestBooking}
                onViewBookings={() => navigateTo('bookings')}
                onBookMore={() => navigateTo('home')}
              />
            )}

            {activeView === 'bookings' && (
              <BookingsView
                bookings={bookings}
                loading={loadingBookings}
                errorMessage={bookingsError}
                onRefresh={() => void refreshBookings()}
                onCancelBooking={handleCancelBooking}
                onOpenShowMap={(eventId, showtimeId) => {
                  setActiveShowId(eventId);
                  setActiveShowtimeId(showtimeId);
                  navigateTo('booking');
                }}
                onBookSeats={() => navigateTo('movies')}
              />
            )}

            {activeView === 'info' && (
              <InfoView
                section={infoSection}
                onChangeSection={setInfoSection}
                onStartBooking={() => navigateTo('booking')}
              />
            )}

            {activeView === 'account' && (
              <AccountView
                profile={account}
                onSaveProfile={handleSaveAccountProfile}
                onGoToBooking={() => navigateTo('booking')}
              />
            )}
          </Suspense>
        </main>

        <Footer
          onNavigateView={navigateTo}
          onNavigateInfo={(section) => {
            setInfoSection(section);
            navigateTo('info');
          }}
        />
      </div>
    </MotionConfig>
  );
}
