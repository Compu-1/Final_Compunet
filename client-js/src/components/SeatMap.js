import Component from '../core/Component.js';
import { ZONES } from '../config.js';
import { formatPrice } from '../utils/format.js';
import '../styles/seatmap.css';

/**
 * Plano interactivo de sillas (RF-1, RF-2).
 * - Pinta las 90 sillas agrupadas por zona y fila, con el color de su estado.
 * - Al hacer clic NO llama al servidor: emite 'seat:toggle' con la acción
 *   ('lock' si está libre, 'release' si es mía). App decide qué hacer.
 */
const VIEW_STATUS = {
  available: { css: '', label: 'Disponible' },
  mine: { css: 'seat--mine', label: 'Seleccionada (mía)' },
  locked: { css: 'seat--locked', label: 'Bloqueada (otro)' },
  booked: { css: 'seat--booked', label: 'Vendida' },
};

export default class SeatMap extends Component {
  dependencies(state) {
    return [state.seats, state.pendingSeatIds, state.clientId];
  }

  bindEvents() {
    this.on('click', '.seat[data-seat-id]', (event, button) => {
      const action = button.dataset.status === 'mine' ? 'release' : 'lock';
      this.emit('seat:toggle', { seatId: button.dataset.seatId, action });
    });
  }

  template({ seats, pendingSeatIds, clientId }) {
    if (!seats.length) {
      return '<h2 class="card__title">Distribución de Sillas</h2><p class="muted">Cargando plano…</p>';
    }

    const zones = ZONES.map((zone) => {
      const zoneSeats = seats.filter((s) => s.zone === zone.key);
      const rows = [...new Set(zoneSeats.map((s) => s.row))].sort();
      const rowsHtml = rows.map((row) => {
        const seatsHtml = zoneSeats
          .filter((s) => s.row === row)
          .sort((a, b) => a.number - b.number)
          .map((seat) => this.#seatButton(seat, clientId, pendingSeatIds.includes(seat.id)))
          .join('');
        return `<div class="seatmap__row"><span class="seatmap__row-label">${row}</span>${seatsHtml}</div>`;
      }).join('');

      return `
        <div class="seatmap__zone">
          <h3 class="seatmap__zone-title">${zone.label}</h3>
          ${rowsHtml}
        </div>`;
    }).join('');

    return `
      <h2 class="card__title">Distribución de Sillas</h2>
      <div class="seatmap">
        <div class="seatmap__stage">— ESCENARIO —</div>
        ${zones}
      </div>
      ${this.#legend()}`;
  }

  // Traduce el estado del servidor a lo que ve ESTE cliente
  #statusFor(seat, clientId) {
    if (seat.state === 'BOOKED') return 'booked';
    if (seat.state === 'LOCKED') return seat.lockedBy === clientId ? 'mine' : 'locked';
    return 'available';
  }

  #seatButton(seat, clientId, isPending) {
    const status = this.#statusFor(seat, clientId);
    const view = VIEW_STATUS[status];
    const clickable = (status === 'available' || status === 'mine') && !isPending;
    const css = ['seat', view.css, isPending ? 'seat--pending' : ''].filter(Boolean).join(' ');
    const tooltip = `Silla ${seat.id} · ${formatPrice(seat.price)} · ${view.label}`;

    return `
      <button type="button" class="${css}" data-seat-id="${seat.id}" data-status="${status}"
              title="${tooltip}" aria-label="${tooltip}" ${clickable ? '' : 'disabled'}>
        ${seat.number}
      </button>`;
  }

  #legend() {
    const items = Object.values(VIEW_STATUS).map((v) => `
      <span class="legend__item"><span class="seat ${v.css}"></span>${v.label}</span>`).join('');
    return `<div class="legend"><strong>Convenciones:</strong>${items}</div>`;
  }
}