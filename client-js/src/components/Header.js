import Component from '../core/Component.js';
import { ZONES } from '../config.js';
import { escapeHtml, formatPrice } from '../utils/format.js';
import '../styles/header.css';

/**
 * Encabezado (RF-1): datos del evento, precios por zona,
 * contadores en tiempo real y estado de la conexión con el servidor.
 */
const CONNECTION_LABEL = {
  connecting: 'CONECTANDO…',
  online: 'ONLINE',
  offline: 'OFFLINE',
};

export default class Header extends Component {
  // Solo se re-dibuja si cambia la info del evento o el estado de la conexión
  dependencies(state) {
    return [state.event, state.connection];
  }

  template({ event, connection }) {
    const subtitle = event
      ? `Evento: ${escapeHtml(event.name)} · ${escapeHtml(event.venue)} · ${escapeHtml(event.date)} · Aforo total: ${event.totalSeats} sillas`
      : 'Cargando información del evento…';

    const prices = event
      ? ZONES.map((z) => `<span class="price-tag">${z.label}: <strong>${formatPrice(event.prices[z.key])}</strong></span>`).join('')
      : '';

    return `
      <header class="header card">
        <div>
          <h1 class="header__title">Icesi Live Arena — Reserva de Boletas</h1>
          <p class="muted">${subtitle}</p>
          <div class="header__prices">${prices}</div>
        </div>
        <div class="header__stats">
          ${this.#stat('Disponibles', event?.availableSeats)}
          ${this.#stat('Retenidas', event?.lockedSeats)}
          ${this.#stat('Ocupadas', event?.bookedSeats)}
          <div class="stat">
            <div class="stat__label">Estado</div>
            <div class="stat__value stat__value--${connection}">${CONNECTION_LABEL[connection]}</div>
          </div>
        </div>
      </header>`;
  }

  #stat(label, value) {
    return `
      <div class="stat">
        <div class="stat__label">${label}</div>
        <div class="stat__value">${value ?? '—'}</div>
      </div>`;
  }
}