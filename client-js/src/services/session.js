/**
 * Identificador de sesión del cliente (clientId).
 * Se guarda en sessionStorage: cada PESTAÑA del navegador es un cliente distinto.
 * Así se pueden abrir varias pestañas para probar la concurrencia (Fase 2, punto 5).
 * Si se recarga la pestaña, conserva el mismo id y no pierde sus bloqueos.
 */
const STORAGE_KEY = 'icesi-live-arena.clientId';

function randomId() {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return 'WEB-' + Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

export function getClientId() {
  try {
    let id = sessionStorage.getItem(STORAGE_KEY);
    if (!id) {
      id = randomId();
      sessionStorage.setItem(STORAGE_KEY, id);
    }
    return id;
  } catch {
    // sessionStorage bloqueado (modo privado estricto): id válido solo mientras la página esté abierta
    return (getClientId.fallback ??= randomId());
  }
}