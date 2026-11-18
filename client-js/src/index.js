import './styles/main.css';
import App from './App.js';
import MockBookingApi from './services/MockBookingApi.js';

// Punto de entrada. Para usar el servidor real (Fase 3) solo se cambia el API:
//   new App(new IceBookingApi()).start();
new App(new MockBookingApi()).start();