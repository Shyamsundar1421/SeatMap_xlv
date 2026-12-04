export type AppView =
  | 'home'
  | 'movies'
  | 'theatre'
  | 'events'
  | 'details'
  | 'booking'
  | 'checkout'
  | 'confirmation'
  | 'bookings'
  | 'account'
  | 'info';

export type InfoSection = 'about' | 'help' | 'contact' | 'terms' | 'privacy';

export type BookingType = 'cinema' | 'theatre' | 'event';

export type SeatCategory = 'standard' | 'premium' | 'accessible';

export type ViewingPreference = 'center' | 'front' | 'back';

export type SeatStatus =
  | 'available'
  | 'selected'
  | 'booked'
  | 'held'
  | 'blocked';

export interface SeatDefinition {
  id: string;
  rowLabel: string; // 'A' .. 'J'
  rowIndex: number; // 0 .. 9
  seatNumber: number; // 1 .. 16
  code: string; // e.g. 'E8'
  segmentIndex: number; // 0, 1, 2... separated by aisles
  aisleLeft: boolean;
  aisleRight: boolean;
  category: SeatCategory;
  price: number;
  accessible: boolean;
  defaultBooked: boolean;
  defaultBlocked: boolean;
}

export interface SeatWithStatus extends SeatDefinition {
  status: SeatStatus;
  heldByCurrentSession: boolean;
  holdExpiresAt: number | null;
}

export interface ShowtimeOption {
  id: string;
  dateISO: string;
  dateLabel: string;
  timeLabel: string;
  auditoriumName: string;
  screenLabel: string;
}

export interface VenueShow {
  id: string;
  bookingType: BookingType;
  bookingTypeLabel: string;
  venueId: string;
  venueName: string;
  city: string;
  title: string;
  subtitle: string;
  description: string;
  genre: string;
  language: string;
  rating: string;
  durationLabel: string;
  posterUrl: string;
  amenities: string[];
  aisleAfterSeats: number[];
  standardPrice: number;
  premiumPrice: number;
  accessiblePrice: number;
  rows: string[];
  seatsPerRow: number;
  showtimes: ShowtimeOption[];
  seats: SeatDefinition[];
}

export interface SeatGroupRecommendation {
  seats: SeatDefinition[];
  rowLabel: string;
  seatNumbers: number[];
  categoryLabel: string;
  totalPrice: number;
  score: number;
  explanation: string;
  isExactMatch: boolean;
}

export interface SplitSuggestion {
  groups: SeatGroupRecommendation[];
  totalSeats: number;
  totalPrice: number;
  explanation: string;
}

export interface RecommendationResult {
  requestedCount: number;
  isInvalidQuantity?: boolean;
  bestGroup: SeatGroupRecommendation | null;
  alternatives: SeatGroupRecommendation[];
  splitSuggestion: SplitSuggestion | null;
  summaryExplanation: string;
}

export type DeliveryMethod = 'mobile_qr' | 'will_call';
export type PaymentMethod = 'card' | 'express';

export type ApiErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'FORBIDDEN'
  | 'SEAT_UNAVAILABLE'
  | 'HOLD_EXPIRED'
  | 'HOLD_REQUIRED'
  | 'ALREADY_CANCELLED'
  | 'RATE_LIMITED'
  | 'INTERNAL_ERROR';

export interface VenueSummary {
  id: string;
  name: string;
  city: string;
  bookingType: BookingType;
  bookingTypeLabel: string;
  halls: Array<{
    id: string;
    name: string;
    screenLabel: string;
    seatsPerRow: number;
    aisleAfterSeats: number[];
  }>;
}

export interface BookedSeatSnapshot {
  id: string;
  rowLabel: string;
  seatNumber: number;
  code: string;
  category: SeatCategory;
  price: number;
  seatStatus?: 'ACTIVE' | 'RELEASED';
}

export interface BookingRecord {
  bookingRef: string;
  eventId: string;
  showtimeId: string;
  bookingType: BookingType;
  eventTitle: string;
  venueName: string;
  auditoriumName: string;
  showtimeLabel: string;
  attendeeName: string;
  attendeeEmail: string;
  attendeePhone: string;
  deliveryMethod: DeliveryMethod;
  paymentSummary: string;
  seats: BookedSeatSnapshot[];
  subtotal: number;
  serviceFee: number;
  total: number;
  status: 'CONFIRMED' | 'CANCELLED';
  createdAt: string;
  cancelledAt?: string | null;
}

export interface AccountProfile {
  sessionId: string;
  name: string;
  email: string;
  phone: string;
}
