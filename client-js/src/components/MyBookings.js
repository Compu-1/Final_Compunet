import Component from '../core/Component.js';
import { escapeHtml, formatPrice } from '../utils/format.js';
import '../styles/bookings.css';

/**
 * Historial de compras confirmadas del cliente (RF-6).
 * Muestra lo que devuelve getMyBookings(clientId).
 */
const dateFormatter = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short' });

export default class MyBookings extends Component {
  dependencies(state) {
    return [state.bookings];
  }

  template({ bookings }) {
    const content = bookings.length
      ? `<ul class="bookings__list">${bookings.map((b) => this.#item(b)).join('')}</ul>`
      : '<p class="muted">Aún no tienes compras confirmadas en esta sesión.</p>';

    return `<h2 class="card__title">Mis Reservas (${bookings.length})</h2>${content}`;
  }

  #item(b) {
    return `
      <li class="booking">
        <div class="booking__top">
          <span class="booking__code">${escapeHtml(b.bookingCode)}</span>
          <span>${formatPrice(b.totalAmount)}</span>
        </div>
        <div>Sillas: ${b.seatIds.map(escapeHtml).join(', ')}</div>
        <div class="muted">${dateFormatter.format(new Date(b.timestamp))}</div>
      </li>`;
  }
}