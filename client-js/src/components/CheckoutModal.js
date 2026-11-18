import Component from '../core/Component.js';
import { escapeHtml, formatPrice, formatTime } from '../utils/format.js';
import '../styles/modal.css';

/**
 * Modal de confirmación de compra (RF-5).
 * Estado que lee: state.checkout =
 *   null                                   -> modal cerrado
 *   { status: 'form' | 'submitting' | 'done', seatIds, total, expiresAt, form, error, result }
 *
 * Solo depende de state.checkout (NO de state.seats): así el refresco del plano
 * cada 3 s no borra lo que el usuario está escribiendo.
 *
 * Eventos que emite: 'checkout:submit' { name, email }, 'checkout:close'
 */
const EMAIL_REGEX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default class CheckoutModal extends Component {
  #intervalId = null;
  #lastStatus = null;

  dependencies(state) {
    return [state.checkout];
  }

  bindEvents() {
    this.on('click', '[data-action="close"]', () => this.#close());
    this.on('click', '.modal-backdrop', (e, backdrop) => {
      if (e.target === backdrop) this.#close(); // clic fuera de la tarjeta
    });
    this.on('submit', 'form', (e, form) => {
      e.preventDefault();
      this.#submit(form);
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') this.#close();
    });
  }

  template({ checkout }) {
    if (!checkout) return '';
    const body = checkout.status === 'done' ? this.#receipt(checkout) : this.#form(checkout);
    return `
      <div class="modal-backdrop">
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="modal-title">
          <div class="modal__header">
            <span id="modal-title">${checkout.status === 'done' ? 'Compra confirmada' : 'Confirmación de compra'}</span>
            <button type="button" class="modal__close" data-action="close" aria-label="Cerrar">✕</button>
          </div>
          <div class="modal__body">${body}</div>
        </div>
      </div>`;
  }

  #form({ seatIds, total, form, error, status }) {
    const submitting = status === 'submitting';
    return `
      <div>
        <h3>Datos del Comprador</h3>
        <p class="muted">Ingrese su información para emitir el boleto.</p>
      </div>
      <div class="modal__summary">
        <div>Sillas: <strong>${seatIds.join(', ')}</strong> · Valor total: <strong>${formatPrice(total)}</strong></div>
        <div class="muted">Retención activa: <span data-countdown>--:--</span> restantes</div>
      </div>
      ${error ? `<div class="modal__alert" role="alert">${escapeHtml(error)}</div>` : ''}
      <form novalidate>
        <div class="field" data-field="name">
          <label for="customer-name">Nombre Completo</label>
          <input id="customer-name" name="name" autocomplete="name" value="${escapeHtml(form.name)}" ${submitting ? 'disabled' : ''}>
          <span class="field__error"></span>
        </div>
        <div class="field" data-field="email" style="margin-top:10px">
          <label for="customer-email">Correo Electrónico</label>
          <input id="customer-email" name="email" type="email" autocomplete="email" value="${escapeHtml(form.email)}" ${submitting ? 'disabled' : ''}>
          <span class="field__error"></span>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;margin-top:16px">
          <button type="submit" class="btn btn--primary" ${submitting ? 'disabled' : ''}>
            ${submitting ? 'Procesando pago…' : 'Finalizar y Pagar'}
          </button>
          <button type="button" class="btn" data-action="close" ${submitting ? 'disabled' : ''}>Volver al Plano</button>
        </div>
      </form>`;
  }

  #receipt({ result }) {
    return `
      <div class="receipt">
        <div class="receipt__title">— COMPROBANTE GENERADO —</div>
        <div class="muted">${escapeHtml(result.message)}</div>
        <div class="receipt__code">CÓDIGO: ${escapeHtml(result.bookingCode)}</div>
        <div>Sillas: <strong>${result.seatIds.join(', ')}</strong></div>
        <div>Total pagado: <strong>${formatPrice(result.totalAmount)}</strong></div>
        <div class="muted">A nombre de ${escapeHtml(result.customerName)} · ${escapeHtml(result.customerEmail)}</div>
      </div>
      <button type="button" class="btn btn--primary" data-action="close">Volver al Plano</button>`;
  }

  afterRender({ checkout }) {
    const status = checkout?.status ?? null;

    // Al abrir el formulario, poner el cursor en el primer campo
    if (status === 'form' && this.#lastStatus === null) {
      this.container.querySelector('#customer-name')?.focus();
    }
    this.#lastStatus = status;

    clearInterval(this.#intervalId);
    this.#intervalId = null;
    if (status === 'form' || status === 'submitting') {
      const tick = () => {
        const el = this.container.querySelector('[data-countdown]');
        if (el) el.textContent = formatTime((checkout.expiresAt - Date.now()) / 1000);
      };
      tick();
      this.#intervalId = setInterval(tick, 1000);
    }
  }

  #close() {
    const checkout = this.store.getState().checkout;
    if (checkout && checkout.status !== 'submitting') this.emit('checkout:close');
  }

  // Validación en el cliente (el servidor vuelve a validar: nunca confiar solo en el navegador)
  #submit(form) {
    const name = form.elements.name.value.trim();
    const email = form.elements.email.value.trim();
    const errors = {
      name: name.length < 3 ? 'Ingrese su nombre completo (mínimo 3 caracteres).' : '',
      email: EMAIL_REGEX.test(email) ? '' : 'Ingrese un correo electrónico válido (ej: nombre@dominio.com).',
    };

    Object.entries(errors).forEach(([field, message]) => {
      const wrapper = form.querySelector(`[data-field="${field}"]`);
      wrapper.classList.toggle('field--invalid', Boolean(message));
      wrapper.querySelector('.field__error').textContent = message;
    });

    if (errors.name || errors.email) {
      form.querySelector('.field--invalid input').focus();
      return;
    }
    this.emit('checkout:submit', { name, email });
  }
}