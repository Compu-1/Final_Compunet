/**
 * Estado global observable (patrón Observer / pub-sub).
 * - Es la ÚNICA fuente de verdad de la app.
 * - Nunca se modifica el estado directamente: se usa setState(),
 *   que crea un objeto NUEVO y avisa a todos los suscriptores.
 */
export default class Store {
  #state;
  #listeners = new Set();

  constructor(initialState = {}) {
    this.#state = initialState;
  }

  getState() {
    return this.#state;
  }

  // Acepta un objeto parcial o una función (estadoAnterior) => cambios
  setState(changes) {
    const prev = this.#state;
    const partial = typeof changes === 'function' ? changes(prev) : changes;
    this.#state = { ...prev, ...partial };
    this.#listeners.forEach((listener) => listener(this.#state, prev));
  }

  // Devuelve una función para cancelar la suscripción
  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}