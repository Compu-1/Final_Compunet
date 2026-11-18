import Component from '../core/Component.js';
import { ZONES } from '../config.js';
import { formatPrice, formatTime } from '../utils/format.js';
import '../styles/cart.css';

/**
 * Resumen de selección / carrito (RF-3, RF-4).
 * - El carrito NO se guarda aparte: se DERIVA del estado de las sillas
 *   (las que están LOCKED a nombre de este cliente). Así nunca se desincroniza.
 * - Temporizador reactivo: cada segundo actualiza solo el texto del reloj
 *   (sin redibujar todo). Cuando un bloqueo llega a 0 emite 'cart:expired'.
 *
 * Eventos que emite: 'seat:toggle' (quitar una), 'cart:release-all', 'checkout:open', 'cart:expired'
 */
const WARNING_SECONDS = 20;
const ZONE_LABEL = Object.fromEntries(ZONES.map((z) => [z.key, z.label.replace('Zona ', '')]));

export default class Cart extends Component {
  #intervalId = null;
  #items = [];
  #notifiedExpired = new Set(); // evita avisar dos veces la misma silla vencida

  dependencies(state) {
    return [state.seats, state.clientId, state.pendingSeatIds];
  }

  bindEvents() {
    this.on('click', '[data-remove]', (e, btn) =>
      this.emit('seat:toggle', { seatId: btn.dataset.remove, action: 'release' }));
    this.on('click', '[data-action="release-all"]', () =>
      this.emit('cart:release-all', { seatIds: this.#items.map((s) => s.id) }));
    this.on('click', '[data-action="checkout"]', () =>
      this.emit('checkout:open', { seatIds: this.#items.map((s) => s.id) }));
  }

  template({ seats, clientId, pendingSeatIds }) {
    this.#items = seats
      .filter((s) => s.state === 'LOCKED' && s.lockedBy === clientId)
      .sort((a, b) => a.id.localeCompare(b.id, 'es', { numeric: true }));

    if (!this.#items.length) {
      return `
        <h2 class="card__title">Resumen de Selección</h2>
        <div class="cart__empty muted">
          Aún no tienes sillas retenidas.<br>Selecciona una silla disponible en el plano.
        </div>`;
    }

    const busy = pendingSeatIds.length > 0;
    const total = this.#items.reduce((sum, s) => sum + s.price, 0);
    const list = this.#items.map((s) => `
      <li class="cart__item">
        <span class="cart__item-name">Silla ${s.id} (${ZONE_LABEL[s.zone]})</span>
        <span class="cart__item-right">
          <span class="cart__item-time" data-expires="${s.lockExpiresAt}"></span>
          <strong>${formatPrice(s.price)}</strong>
          <button type="button" class="cart__remove" data-remove="${s.id}"
                  title="Liberar silla ${s.id}" aria-label="Liberar silla ${s.id}"
                  ${pendingSeatIds.includes(s.id) ? 'disabled' : ''}>✕</button>
        </span>
      </li>`).join('');

    return `
      <h2 class="card__title">Resumen de Selección</h2>
      <div class="cart__timer" data-timer>
        <span>Tiempo de retención:</span>
        <span class="cart__timer-value" data-timer-value>--:--</span>
      </div>
      <p class="muted">Sillas en retención (${this.#items.length}):</p>
      <ul class="cart__list">${list}</ul>
      <div class="cart__total">
        <span class="muted">Total a pagar:</span>
        <span class="cart__total-value">${formatPrice(total)}</span>
      </div>
      <div class="cart__actions">
        <button type="button" class="btn btn--primary" data-action="checkout" ${busy ? 'disabled' : ''}>Confirmar Reserva</button>
        <button type="button" class="btn" data-action="release-all" ${busy ? 'disabled' : ''}>Liberar Sillas</button>
      </div>`;
  }

  afterRender() {
    // Olvida avisos de sillas que ya no están en el carrito
    const ids = new Set(this.#items.map((s) => s.id));
    [...this.#notifiedExpired].forEach((id) => { if (!ids.has(id)) this.#notifiedExpired.delete(id); });

    if (this.#items.length && !this.#intervalId) {
      this.#intervalId = setInterval(() => this.#tick(), 1000);
    } else if (!this.#items.length && this.#intervalId) {
      clearInterval(this.#intervalId);
      this.#intervalId = null;
    }
    this.#tick();
  }

  // Se ejecuta cada segundo: SOLO cambia textos, no vuelve a generar el HTML
  #tick() {
    if (!this.#items.length) return;
    const now = Date.now();
    const secondsLeft = (expiresAt) => Math.max(0, (expiresAt - now) / 1000);

    this.container.querySelectorAll('[data-expires]').forEach((el) => {
      el.textContent = formatTime(secondsLeft(Number(el.dataset.expires)));
    });

    // El reloj grande muestra el bloqueo que vence primero
    const earliest = Math.min(...this.#items.map((s) => s.lockExpiresAt));
    const left = secondsLeft(earliest);
    this.container.querySelector('[data-timer-value]').textContent = formatTime(left);
    this.container.querySelector('[data-timer]').classList.toggle('cart__timer--warning', left <= WARNING_SECONDS);

    const expired = this.#items
      .filter((s) => s.lockExpiresAt <= now && !this.#notifiedExpired.has(s.id))
      .map((s) => s.id);
    if (expired.length) {
      expired.forEach((id) => this.#notifiedExpired.add(id));
      this.emit('cart:expired', { seatIds: expired });
    }
  }
}