import ApiError, { ErrorType } from './ApiError.js';
import { LOCK_SECONDS } from '../config.js';

/**
 * API SIMULADO (Fase 1): imita en memoria el comportamiento del servidor Java,
 * para construir y probar la interfaz sin depender del backend.
 *
 * CONTRATO (lo debe cumplir también IceBookingApi en la Fase 3):
 *  - Todos los métodos son async (devuelven Promesas), igual que una llamada RPC.
 *  - Devuelven objetos JS planos (no structs de Ice):
 *      Seat    = { id, zone, row, number, price, state, lockedBy, lockExpiresAt }
 *      zone    = 'ZONEVIP' | 'ZONEPLATEA' | 'ZONEGENERAL'
 *      state   = 'AVAILABLE' | 'LOCKED' | 'BOOKED'
 *  - Los errores se lanzan como ApiError con su tipo.
 */
const LATENCY_MS = 150;
const OTHER_CLIENT = 'OTRO-CLIENTE';

const ROWS = [
  { rows: ['A', 'B'], zone: 'ZONEVIP', price: 120000 },
  { rows: ['C', 'D', 'E'], zone: 'ZONEPLATEA', price: 75000 },
  { rows: ['F', 'G', 'H', 'I'], zone: 'ZONEGENERAL', price: 45000 },
];

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export default class MockBookingApi {
  #seats = new Map();
  #bookings = [];

  async connect() {
    await delay(LATENCY_MS);
    this.#initSeats();
  }

  async getEventInfo() {
    await delay(LATENCY_MS);
    this.#releaseExpired();
    const all = [...this.#seats.values()];
    const count = (state) => all.filter((s) => s.state === state).length;
    return {
      id: 'EVT-2026-LIVE',
      name: 'Concierto Icesi Live Rock & Pop 2026',
      date: '2026-11-28 20:00',
      venue: 'Auditorio Manuelita - Universidad Icesi',
      totalSeats: all.length,
      availableSeats: count('AVAILABLE'),
      lockedSeats: count('LOCKED'),
      bookedSeats: count('BOOKED'),
      prices: { ZONEVIP: 120000, ZONEPLATEA: 75000, ZONEGENERAL: 45000 },
    };
  }

  async getAllSeats() {
    await delay(LATENCY_MS);
    this.#releaseExpired();
    return [...this.#seats.values()].map((s) => ({ ...s }));
  }

  async lockSeat(seatId, clientId) {
    await delay(LATENCY_MS);
    const seat = this.#find(seatId);
    this.#releaseExpired();

    if (seat.state === 'LOCKED' && seat.lockedBy === clientId) {
      seat.lockExpiresAt = Date.now() + LOCK_SECONDS * 1000; // renovación
      return { seatId, expiresAt: seat.lockExpiresAt, message: 'Bloqueo renovado con éxito.' };
    }
    if (seat.state !== 'AVAILABLE') {
      throw new ApiError(ErrorType.SEAT_NOT_AVAILABLE,
        `La silla ${seatId} ya no se encuentra disponible (Estado: ${seat.state}).`);
    }
    seat.state = 'LOCKED';
    seat.lockedBy = clientId;
    seat.lockExpiresAt = Date.now() + LOCK_SECONDS * 1000;
    return { seatId, expiresAt: seat.lockExpiresAt, message: 'Silla bloqueada exitosamente.' };
  }

  async releaseSeat(seatId, clientId) {
    await delay(LATENCY_MS);
    const seat = this.#find(seatId);
    if (seat.state === 'LOCKED' && seat.lockedBy === clientId) {
      this.#free(seat);
      return true;
    }
    return false;
  }

  async confirmBooking(seatIds, clientId, customerName, customerEmail) {
    await delay(LATENCY_MS * 3);
    if (!seatIds?.length) {
      throw new ApiError(ErrorType.INVALID_BOOKING, 'Debe seleccionar al menos una silla para completar la reserva.');
    }
    if (!customerName?.trim()) {
      throw new ApiError(ErrorType.INVALID_BOOKING, 'El nombre del comprador es obligatorio.');
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(customerEmail?.trim() ?? '')) {
      throw new ApiError(ErrorType.INVALID_BOOKING, 'El correo electrónico del comprador es inválido.');
    }

    const ids = [...new Set(seatIds)];
    const seats = ids.map((id) => this.#find(id));
    for (const seat of seats) {
      if (seat.state === 'BOOKED') {
        throw new ApiError(ErrorType.BOOKING, `La silla ${seat.id} ya fue vendida definitivamente.`);
      }
      if (seat.state !== 'LOCKED' || seat.lockExpiresAt <= Date.now()) {
        throw new ApiError(ErrorType.LOCK_EXPIRED, `El bloqueo temporal de la silla ${seat.id} ha expirado.`);
      }
      if (seat.lockedBy !== clientId) {
        throw new ApiError(ErrorType.BOOKING, `La silla ${seat.id} se encuentra bloqueada por otro comprador.`);
      }
    }

    seats.forEach((seat) => {
      seat.state = 'BOOKED';
      seat.lockExpiresAt = 0;
    });
    const booking = {
      bookingCode: this.#newCode(),
      clientId,
      customerName: customerName.trim(),
      customerEmail: customerEmail.trim(),
      seatIds: ids,
      totalAmount: seats.reduce((sum, s) => sum + s.price, 0),
      timestamp: Date.now(),
    };
    this.#bookings.push(booking);
    return { ...booking, message: 'Reserva confirmada con éxito. Disfrute del evento.' };
  }

  async getMyLockedSeats(clientId) {
    await delay(LATENCY_MS);
    this.#releaseExpired();
    return [...this.#seats.values()]
      .filter((s) => s.state === 'LOCKED' && s.lockedBy === clientId)
      .map((s) => ({ ...s }));
  }

  async getMyBookings(clientId) {
    await delay(LATENCY_MS);
    return this.#bookings.filter((b) => b.clientId === clientId).map((b) => ({ ...b }));
  }

  // ---------------- privados ----------------

  #initSeats() {
    this.#seats.clear();
    for (const group of ROWS) {
      for (const row of group.rows) {
        for (let number = 1; number <= 10; number++) {
          const id = `${row}-${number}`;
          this.#seats.set(id, {
            id, zone: group.zone, row, number, price: group.price,
            state: 'AVAILABLE', lockedBy: '', lockExpiresAt: 0,
          });
        }
      }
    }
    // Datos de ejemplo para ver todos los estados en el plano
    ['A-3', 'A-10', 'B-4', 'C-9', 'F-5', 'F-6'].forEach((id) => {
      Object.assign(this.#seats.get(id), { state: 'BOOKED', lockedBy: OTHER_CLIENT });
    });
    ['A-8', 'C-4', 'G-2'].forEach((id) => {
      Object.assign(this.#seats.get(id), {
        state: 'LOCKED', lockedBy: OTHER_CLIENT, lockExpiresAt: Date.now() + 45000,
      });
    });
  }

  #find(seatId) {
    const seat = this.#seats.get(seatId);
    if (!seat) throw new ApiError(ErrorType.SEAT_NOT_FOUND, `Silla no encontrada: ${seatId}`);
    return seat;
  }

  #free(seat) {
    seat.state = 'AVAILABLE';
    seat.lockedBy = '';
    seat.lockExpiresAt = 0;
  }

  #releaseExpired() {
    const now = Date.now();
    for (const seat of this.#seats.values()) {
      if (seat.state === 'LOCKED' && seat.lockExpiresAt <= now) this.#free(seat);
    }
  }

  #newCode() {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
    let code;
    do {
      code = 'RES-' + Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    } while (this.#bookings.some((b) => b.bookingCode === code));
    return code;
  }
}