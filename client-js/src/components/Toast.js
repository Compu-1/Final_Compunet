import Component from '../core/Component.js';
import { escapeHtml } from '../utils/format.js';
import '../styles/toast.css';

/**
 * Notificaciones flotantes (RF-7): éxito, errores remotos, desconexión…
 * Estado que lee: state.toasts = [{ id, type: 'success'|'error'|'warning'|'info', message }]
 * La app agrega y quita toasts; este componente solo los pinta.
 *
 * Evento que emite: 'toast:dismiss' { id }
 */
const ICON = { success: '✅', error: '⛔', warning: '⚠️', info: 'ℹ️' };

export default class Toast extends Component {
  dependencies(state) {
    return [state.toasts];
  }

  bindEvents() {
    this.on('click', '[data-dismiss]', (e, btn) =>
      this.emit('toast:dismiss', { id: Number(btn.dataset.dismiss) }));
  }

  template({ toasts }) {
    const items = toasts.map((t) => `
      <div class="toast toast--${t.type}" role="${t.type === 'error' ? 'alert' : 'status'}">
        <span>${ICON[t.type] ?? ''}</span>
        <span class="toast__message">${escapeHtml(t.message)}</span>
        <button type="button" class="toast__close" data-dismiss="${t.id}" aria-label="Cerrar notificación">✕</button>
      </div>`).join('');
    return `<div class="toasts" aria-live="polite">${items}</div>`;
  }
}