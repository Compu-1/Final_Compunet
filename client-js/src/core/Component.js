/**
 * Clase base de los componentes.
 * Cada componente hijo define:
 *   - template(state): devuelve el HTML (string) a partir del estado
 *   - dependencies(state): qué partes del estado le importan
 *   - bindEvents(): escucha clics/inputs (se llama UNA sola vez)
 *
 * El componente solo se vuelve a dibujar si cambió alguna de sus dependencias.
 * Eso evita, por ejemplo, borrar lo que el usuario escribe en el formulario
 * cada vez que se refresca el plano de sillas.
 */
export default class Component {
  #deps = null;

  constructor(store) {
    this.store = store;
    this.container = null;
  }

  mount(container) {
    this.container = container;
    this.bindEvents();
    this.update(true);
    this.unsubscribe = this.store.subscribe(() => this.update());
  }

  update(force = false) {
    const state = this.store.getState();
    const deps = this.dependencies(state);
    if (!force && !this.#hasChanged(deps)) return;
    this.#deps = deps;
    this.container.innerHTML = this.template(state);
    this.afterRender(state);
  }

  // --- Métodos que los hijos sobrescriben ---
  template(state) { return ''; }
  dependencies(state) { return [state]; }
  bindEvents() {}
  afterRender(state) {}

  // Avisa "algo pasó" hacia arriba (App lo escucha). El componente no decide qué hacer.
  emit(eventName, detail = {}) {
    this.container.dispatchEvent(new CustomEvent(eventName, { detail, bubbles: true }));
  }

  // Delegación de eventos: un solo listener en el contenedor sirve para
  // todos los hijos, aunque el HTML se vuelva a generar.
  on(type, selector, handler) {
    this.container.addEventListener(type, (event) => {
      const target = event.target.closest(selector);
      if (target && this.container.contains(target)) handler(event, target);
    });
  }

  #hasChanged(deps) {
    if (!this.#deps || deps.length !== this.#deps.length) return true;
    return deps.some((value, i) => value !== this.#deps[i]);
  }
}