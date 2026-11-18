// Configuración central: si algo cambia (puerto, tiempos), se cambia solo aquí.

// Host del servidor: el mismo desde donde se sirve la página.
// En tu PC es "localhost"; en la VM será la IP de la VM, sin tocar código.
const HOST = window.location.hostname || 'localhost';

// Proxy de Ice: identidad del servant + endpoint WebSocket (puerto 10002)
export const ICE_PROXY = `BookingService:ws -h ${HOST} -p 10002`;

export const LOCK_SECONDS = 90;          // duración del bloqueo temporal
export const REFRESH_INTERVAL_MS = 3000; // cada cuánto se refresca el plano

// Orden y nombre visible de las zonas (las llaves coinciden con el enum SeatZone del .ice)
export const ZONES = [
  { key: 'ZONEVIP', label: 'Zona VIP' },
  { key: 'ZONEPLATEA', label: 'Zona Platea' },
  { key: 'ZONEGENERAL', label: 'Zona General' },
];