import Store from './core/Store.js';
import Header from './components/Header.js';
import SeatMap from './components/SeatMap.js';
import Cart from './components/Cart.js';
import CheckoutModal from './components/CheckoutModal.js';
import MyBookings from './components/MyBookings.js';
import Toast from './components/Toast.js';
import { ErrorType } from './services/ApiError.js';
import { getClientId } from './services/session.js';
import { REFRESH_INTERVAL_MS } from './config.js';

/**
 * Controlador de la aplicación.
 *  - Crea el Store (estado global) y monta cada componente en su contenedor.
 *  - Escucha los eventos que emiten los componentes ('seat:toggle', 'checkout:submit'...).
 *  - Llama al API (mock o Ice: recibe cualquiera que cumpla el mismo contrato).
 *  - Actualiza el estado; los componentes se re-dibujan solos.
 *
 * Es el ÚNICO lugar que conoce a la vez el API, el estado y los componentes.
 */
const RECONNECT_DELAY_MS = 5000;

export default class App {
  #api;
  #store;
  #toastSeq = 0;
  #refreshing = false;

  constructor(api) {
    this.#api = api;
    this.#store = new Store({
      connection: 'connecting', // 'connecting' | 'online' | 'offline'
      clientId: getClientId(),
      event: null,
      seats: [],
      pendingSeatIds: [],       // sillas esperando respuesta del servidor
      bookings: [],
      checkout: null,           // estado del modal de compra
      toasts: [],
    });
  }

  async start() {
    this.#mountComponents();
    this.#bindEvents();
    await this.#connect();
    setInterval(() => this.#refresh(), REFRESH_INTERVAL_MS); // tiempo real (RF-1)
  }

  // ======================= Montaje =======================

  #mountComponents() {
    const mount = (ComponentClass, id) => new ComponentClass(this.#store).mount(document.getElementById(id));
    mount(Header, 'header');
    mount(SeatMap, 'seat-map');
    mount(Cart, 'cart');
    mount(MyBookings, 'my-bookings');
    mount(CheckoutModal, 'modal-root');
    mount(Toast, 'toast-root');
  }

  #bindEvents() {
    const handlers = {
      'seat:toggle': (d) => this.#onSeatToggle(d),
      'cart:release-all': (d) => this.#onReleaseAll(d),
      'cart:expired': (d) => this.#onLockExpired(d),
      'checkout:open': () => this.#onCheckoutOpen(),
      'checkout:close': () => this.#store.setState({ checkout: null }),
      'checkout:submit': (d) => this.#onCheckoutSubmit(d),
      'toast:dismiss': (d) => this.#dismiss(d.id),
    };
    Object.entries(handlers).forEach(([name, handler]) =>
      document.addEventListener(name, (event) => handler(event.detail)));
  }

  // ======================= Conexión y datos =======================

  async #connect() {
    try {
      await this.#api.connect();
      this.#store.setState({ connection: 'online' });
      await Promise.all([this.#refresh(), this.#loadBookings()]);
    } catch (error) {
      this.#handleError(error);
      setTimeout(() => this.#connect(), RECONNECT_DELAY_MS); // reintento
    }
  }

  async #refresh() {
    if (this.#refreshing) return; // evita refrescos encimados si el servidor está lento
    this.#refreshing = true;
    try {
      const [event, seats] = await Promise.all([this.#api.getEventInfo(), this.#api.getAllSeats()]);
      this.#store.setState({ event, seats });
      this.#setOnline();
    } catch (error) {
      this.#handleError(error);
    } finally {
      this.#refreshing = false;
    }
  }

  async #loadBookings() {
    try {
      const bookings = await this.#api.getMyBookings(this.#store.getState().clientId);
      this.#store.setState({ bookings });
    } catch (error) {
      this.#handleError(error);
    }
  }

  #setOnline() {
    if (this.#store.getState().connection === 'offline') {
      this.#notify('success', 'Conexión con el servidor restablecida.');
    }
    this.#store.setState({ connection: 'online' });
  }

  // RF-7: todo error remoto pasa por aquí. La app sigue funcionando y el estado local no se pierde.
  #handleError(error) {
    if (error?.type === ErrorType.CONNECTION) {
      if (this.#store.getState().connection !== 'offline') {
        this.#store.setState({ connection: 'offline' });
        this.#notify('error', 'Se perdió la conexión con el servidor. Reintentando…');
      }
      return;
    }
    console.error(error);
    this.#notify('error', error?.message ?? 'Ocurrió un error inesperado.');
  }

  // Marca sillas como "pendientes" mientras dura la llamada remota
  async #withPending(seatIds, action) {
    this.#store.setState((s) => ({ pendingSeatIds: [...s.pendingSeatIds, ...seatIds] }));
    try {
      await action();
    } catch (error) {
      this.#handleError(error);
    } finally {
      this.#store.setState((s) => ({ pendingSeatIds: s.pendingSeatIds.filter((id) => !seatIds.includes(id)) }));
      await this.#refresh();
    }
  }

  // ======================= Handlers de eventos =======================

  #onSeatToggle({ seatId, action }) {
    const { clientId } = this.#store.getState();
    this.#withPending([seatId], () => (action === 'lock'
      ? this.#api.lockSeat(seatId, clientId)
      : this.#api.releaseSeat(seatId, clientId)));
  }

  #onReleaseAll({ seatIds }) {
    const { clientId } = this.#store.getState();
    this.#withPending(seatIds, async () => {
      await Promise.all(seatIds.map((id) => this.#api.releaseSeat(id, clientId)));
      this.#notify('info', `Se liberaron ${seatIds.length} silla(s).`);
    });
  }

  #onLockExpired({ seatIds }) {
    this.#notify('warning', `El tiempo de retención de ${seatIds.join(', ')} expiró. La silla quedó disponible para otros.`);
    const { checkout } = this.#store.getState();
    if (checkout?.status === 'form' && checkout.seatIds.some((id) => seatIds.includes(id))) {
      this.#store.setState({ checkout: null });
    }
    this.#refresh();
  }

  #onCheckoutOpen() {
    const { seats, clientId } = this.#store.getState();
    const mine = seats.filter((s) => s.state === 'LOCKED' && s.lockedBy === clientId);
    if (!mine.length) return;
    this.#store.setState({
      checkout: {
        status: 'form',
        seatIds: mine.map((s) => s.id),
        total: mine.reduce((sum, s) => sum + s.price, 0),
        expiresAt: Math.min(...mine.map((s) => s.lockExpiresAt)),
        form: { name: '', email: '' },
        error: null,
        result: null,
      },
    });
  }

  async #onCheckoutSubmit({ name, email }) {
    const { checkout, clientId } = this.#store.getState();
    const update = (changes) => this.#store.setState((s) => ({ checkout: { ...s.checkout, ...changes } }));

    update({ status: 'submitting', form: { name, email }, error: null });
    try {
      const result = await this.#api.confirmBooking(checkout.seatIds, clientId, name, email);
      update({ status: 'done', result });
      this.#notify('success', `Reserva ${result.bookingCode} confirmada.`);
      await this.#loadBookings();
    } catch (error) {
      update({ status: 'form', error: error?.message ?? 'No fue posible confirmar la compra.' });
      this.#handleError(error);
    } finally {
      await this.#refresh();
    }
  }

  // ======================= Notificaciones =======================

  #notify(type, message) {
    const id = ++this.#toastSeq;
    this.#store.setState((s) => ({ toasts: [...s.toasts, { id, type, message }] }));
    setTimeout(() => this.#dismiss(id), type === 'error' ? 7000 : 4500);
  }

  #dismiss(id) {
    this.#store.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  }
}