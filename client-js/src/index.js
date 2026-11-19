import './styles/main.css';
import App from './App.js';
import IceBookingApi from './services/IceBookingApi.js';
import MockBookingApi from './services/MockBookingApi.js';

// Por defecto usa el servidor real (ZeroC Ice por WebSocket).
// Abriendo http://localhost:3000/?mock se usa el API simulado (útil sin servidor).
const useMock = new URLSearchParams(window.location.search).has('mock');

new App(useMock ? new MockBookingApi() : new IceBookingApi()).start();