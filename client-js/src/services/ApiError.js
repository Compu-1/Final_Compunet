/**
 * Error común para cualquier implementación del API (mock o Ice).
 * Los componentes solo conocen este tipo de error, nunca las excepciones de Ice.
 * Los tipos coinciden con las excepciones declaradas en BookingService.ice.
 */
export const ErrorType = {
  SEAT_NOT_FOUND: 'SeatNotFoundException',
  SEAT_NOT_AVAILABLE: 'SeatNotAvailableException',
  LOCK_EXPIRED: 'LockExpiredException',
  INVALID_BOOKING: 'InvalidBookingException',
  BOOKING: 'BookingException',
  CONNECTION: 'ConnectionError', // servidor caído / sin red
};

export default class ApiError extends Error {
  constructor(type, message) {
    super(message);
    this.name = 'ApiError';
    this.type = type;
  }
}