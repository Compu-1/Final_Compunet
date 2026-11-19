import { Ice } from 'ice';
// Código generado por slice2js a partir de BookingService.ice.
// Al cargarse registra el módulo en window.BookingApp (por eso se importa DESPUÉS de 'ice').
import '../generated/BookingService.js';
import ApiError, { ErrorType } from './ApiError.js';
import { ICE_PROXY, LOCK_SECONDS } from '../config.js';

const { BookingApp } = window;

/**
 * API REAL (Fase 3): llamadas RPC al servidor Java por WebSocket con ZeroC Ice.
 * Cumple el MISMO contrato que MockBookingApi, así que App y los componentes no cambian.
 *
 * Responsabilidades:
 *  1. Crear el Communicator y el proxy tipado BookingServicePrx (ws://HOST:10002).
 *  2. Convertir los structs de Ice (enums, Ice.Long) a objetos JS planos.
 *  3. Traducir las excepciones de Ice a ApiError (RF-7).
 */
export default class IceBookingApi {
  #communicator = null;
  #proxy = null;
  #clockOffsetMs = 0; // diferencia reloj servidor - reloj navegador

  async connect() {
    if (!this.#communicator) {
      const initData = new Ice.InitializationData();
      initData.properties = Ice.createProperties();
      initData.properties.setProperty('Ice.Override.ConnectTimeout', '3000'); // no esperar indefinidamente
      this.#communicator = Ice.initialize(initData);
    }
    try {
      const base = this.#communicator.stringToProxy(ICE_PROXY).ice_invocationTimeout(5000);
      // checkedCast pregunta al servidor si el objeto realmente implementa BookingService
      this.#proxy = await BookingApp.BookingServicePrx.checkedCast(base);
    } catch (error) {
      throw this.#translate(error);
    }
    if (!this.#proxy) {
      throw new ApiError(ErrorType.CONNECTION, 'El servidor no expone el servicio BookingService.');
    }
  }

  async getEventInfo() {
    const e = await this.#call((p) => p.getEventInfo());
    return {
      id: e.id,
      name: e.name,
      date: e.date,
      venue: e.venue,
      totalSeats: e.totalSeats,
      availableSeats: e.availableSeats,
      lockedSeats: e.lockedSeats,
      bookedSeats: e.bookedSeats,
      prices: { ZONEVIP: e.vipPrice, ZONEPLATEA: e.plateaPrice, ZONEGENERAL: e.generalPrice },
    };
  }

  async getAllSeats() {
    const seats = await this.#call((p) => p.getAllSeats());
    return seats.map((s) => this.#toSeat(s));
  }

  async lockSeat(seatId, clientId) {
    const r = await this.#call((p) => p.lockSeat(seatId, clientId));
    const serverExpiresAt = toNumber(r.expiresAt);
    // Estimación del desfase de relojes (importa cuando el servidor está en otra máquina, ej. la VM)
    this.#clockOffsetMs = serverExpiresAt - LOCK_SECONDS * 1000 - Date.now();
    return { seatId: r.seatId, expiresAt: this.#toLocalTime(serverExpiresAt), message: r.message };
  }

  async releaseSeat(seatId, clientId) {
    return this.#call((p) => p.releaseSeat(seatId, clientId));
  }

  async confirmBooking(seatIds, clientId, customerName, customerEmail) {
    const r = await this.#call((p) => p.confirmBooking(seatIds, clientId, customerName, customerEmail));
    return {
      bookingCode: r.bookingCode,
      seatIds: [...r.seatIds],
      totalAmount: r.totalAmount,
      timestamp: this.#toLocalTime(toNumber(r.timestamp)),
      message: r.message,
      customerName: customerName.trim(),
      customerEmail: customerEmail.trim(),
    };
  }

  async getMyLockedSeats(clientId) {
    const seats = await this.#call((p) => p.getMyLockedSeats(clientId));
    return seats.map((s) => this.#toSeat(s));
  }

  async getMyBookings(clientId) {
    const list = await this.#call((p) => p.getMyBookings(clientId));
    return list.map((b) => ({
      bookingCode: b.bookingCode,
      clientId: b.clientId,
      customerName: b.customerName,
      customerEmail: b.customerEmail,
      seatIds: [...b.seatIds],
      totalAmount: b.totalAmount,
      timestamp: this.#toLocalTime(toNumber(b.timestamp)),
    }));
  }

  // ---------------- privados ----------------

  // Toda llamada remota pasa por aquí: un solo lugar para traducir errores
  async #call(invoke) {
    if (!this.#proxy) {
      throw new ApiError(ErrorType.CONNECTION, 'Sin conexión con el servidor de reservas.');
    }
    try {
      return await invoke(this.#proxy);
    } catch (error) {
      throw this.#translate(error);
    }
  }

  #translate(error) {
    // Excepciones declaradas en el .ice (SeatNotAvailableException, LockExpiredException...)
    if (error instanceof Ice.UserException) {
      const type = error.ice_id().split('::').pop();
      return new ApiError(type, error.reason || type);
    }
    // Errores de Ice en tiempo de ejecución: conexión rechazada, timeout, socket cerrado...
    if (error instanceof Ice.LocalException) {
      return new ApiError(ErrorType.CONNECTION, `Sin conexión con el servidor de reservas (${error.ice_id()}).`);
    }
    return error instanceof ApiError ? error : new ApiError(ErrorType.BOOKING, String(error?.message ?? error));
  }

  #toSeat(s) {
    const state = s.state.name; // enum de Ice -> 'AVAILABLE' | 'LOCKED' | 'BOOKED'
    const lockEnd = toNumber(s.lockTimestamp) + toNumber(s.lockDurationSeconds) * 1000;
    return {
      id: s.id,
      zone: s.zone.name,
      row: s.row,
      number: s.number,
      price: s.price,
      state,
      lockedBy: s.lockedByClientId,
      lockExpiresAt: state === 'LOCKED' ? this.#toLocalTime(lockEnd) : 0,
    };
  }

  #toLocalTime(serverMillis) {
    return serverMillis - this.#clockOffsetMs;
  }
}

// Los 'long' de Slice llegan como Ice.Long (JS no tiene enteros de 64 bits)
function toNumber(value) {
  return typeof value === 'number' ? value : value.toNumber();
}