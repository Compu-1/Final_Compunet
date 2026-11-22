# Icesi Live Arena - Reserva de Boletas

Proyecto final de Computación en Internet I (09810 - TIC), Universidad Icesi, 2026-2.

Integrante: (Juan Felipe Martinez) - (A00412033)

Video: (enlace)

## Descripción

Sistema para reservar boletas de un concierto con 90 sillas (20 VIP, 30 Platea y 40 General).

- El servidor está hecho en Java con ZeroC Ice y atiende por dos canales: TCP en el puerto 10000 y WebSocket en el puerto 10002.
- La página web está hecha en JavaScript sin frameworks y se empaqueta con Webpack. Se conecta al servidor por WebSocket.

Cuando un usuario selecciona una silla, esta queda apartada a su nombre por 90 segundos. Si no confirma la compra en ese tiempo, la silla se libera sola y vuelve a estar disponible para los demás. Al confirmar, se genera un código de reserva con el formato RES-XXXXXX.

## Estructura

- `codigo_base/`: servidor Java (Gradle), el contrato `BookingService.ice` y un cliente de consola para pruebas.
- `client-js/`: aplicación web (npm + Webpack).

## Requisitos

- Java 17 o superior
- Node.js 18 o superior

## Cómo ejecutarlo

Primero el servidor, en una terminal:

```
cd codigo_base
.\gradlew :server:runServer
```

Luego la página web, en otra terminal:

```
cd client-js
npm install
npm start
```

Se abre en http://localhost:3000. Para generar la versión de producción en la carpeta `dist/` se usa `npm run build`.

Para probar varios usuarios al mismo tiempo basta con abrir varias pestañas: cada pestaña cuenta como un cliente diferente.

## Prueba de concurrencia

Con el servidor encendido:

```
cd codigo_base
.\gradlew :client:run --args="--test-concurrency"
```

La prueba lanza 10 hilos que intentan apartar la misma silla (A-1) al mismo tiempo. En el código original los 10 lo lograban. Después de la corrección solo 1 lo consigue y los otros 9 son rechazados.

## Qué se corrigió en el servidor

El problema estaba en `BookingServiceImpl.java`. El servidor atiende cada petición en un hilo distinto, y el método que aparta una silla primero revisaba si estaba libre, esperaba un momento y después la marcaba como ocupada. Como nada impedía que varios hilos hicieran eso al mismo tiempo, todos veían la silla libre y todos se la quedaban.

Cambios:

- Los métodos que leen o modifican las sillas ahora son `synchronized`, así que solo un hilo a la vez puede tocar el inventario.
- Para confirmar una compra, cada silla tiene que estar apartada por el mismo cliente y su tiempo no puede haber vencido.
- Un hilo revisa cada segundo y libera las sillas cuyo tiempo ya pasó.
- El código de reserva quedó con el formato pedido (RES- y 6 caracteres).

## Cómo está organizada la página web

El código está en `client-js/src` y se divide así:

- `components/`: cada parte de la pantalla es un componente con su propio archivo CSS. Son el encabezado con los contadores, el plano de sillas, el carrito con el temporizador, la ventana de pago, el historial de reservas y los avisos.
- `core/`: la clase base de los componentes y un objeto que guarda el estado de la aplicación. Cuando el estado cambia, los componentes que dependen de él se vuelven a dibujar.
- `services/`: la conexión con el servidor usando Ice (`IceBookingApi.js`). También hay una versión simulada (`MockBookingApi.js`) que se usó mientras se construía la interfaz; se puede usar abriendo http://localhost:3000/?mock.
- `App.js`: conecta todo. Recibe lo que hace el usuario en los componentes, llama al servidor y actualiza el estado.

Si el servidor se cae, la página lo indica como OFFLINE y sigue intentando conectarse; cuando vuelve, continúa normalmente.