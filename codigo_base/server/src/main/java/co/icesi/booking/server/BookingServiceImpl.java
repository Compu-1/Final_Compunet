package co.icesi.booking.server;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

import com.zeroc.Ice.Current;

import BookingApp.BookingException;
import BookingApp.BookingRecord;
import BookingApp.BookingResult;
import BookingApp.BookingService;
import BookingApp.EventInfo;
import BookingApp.InvalidBookingException;
import BookingApp.LockExpiredException;
import BookingApp.LockResult;
import BookingApp.Seat;
import BookingApp.SeatNotAvailableException;
import BookingApp.SeatNotFoundException;
import BookingApp.SeatState;
import BookingApp.SeatZone;

/**
 * Servant del servicio de reservas.
 *
 * Modelo de concurrencia:
 * Ice atiende cada petición en un hilo distinto de su thread pool (hasta 100 hilos),
 * así que varias peticiones pueden ejecutar métodos de este objeto al mismo tiempo.
 * Todo el estado compartido (seatsMap, bookingsList, eventInfo) se protege con el
 * monitor de este objeto: cada método público es {@code synchronized}, por lo que
 * solo un hilo a la vez puede leer o modificar el inventario.
 *
 * Así la secuencia "verificar que la silla está libre -> marcarla como LOCKED"
 * es atómica y es imposible que dos clientes bloqueen o compren la misma silla.
 */
public class BookingServiceImpl implements BookingService {

    public static final long DEFAULT_LOCK_DURATION_SECONDS = 90;
    private static final String CODE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

    private final EventInfo eventInfo;
    private final Map<String, Seat> seatsMap = new HashMap<>();
    private final List<BookingRecord> bookingsList = new ArrayList<>();
    private final Set<String> usedBookingCodes = new HashSet<>();
    private final SecureRandom random = new SecureRandom();

    // Hilo que libera en el servidor los bloqueos vencidos (RF-3), aunque nadie consulte la silla.
    private final ScheduledExecutorService expirationSweeper;

    public BookingServiceImpl() {
        this.eventInfo = new EventInfo(
                "EVT-2026-LIVE",
                "Concierto Icesi Live Rock & Pop 2026",
                "2026-11-28 20:00",
                "Auditorio Manuelita - Universidad Icesi",
                90, 90, 0, 0,
                120000.0, 75000.0, 45000.0
        );
        initSeats();

        expirationSweeper = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "lock-expiration-sweeper");
            t.setDaemon(true);
            return t;
        });
        expirationSweeper.scheduleAtFixedRate(this::releaseExpiredLocks, 1, 1, TimeUnit.SECONDS);
    }

    // ------------------------------------------------------------------
    // Métodos privados: siempre se llaman desde un método synchronized,
    // es decir, con el monitor ya adquirido.
    // ------------------------------------------------------------------

    private void initSeats() {
        seatsMap.clear();
        bookingsList.clear();
        usedBookingCodes.clear();

        createSeatsForZone("A", 1, 10, SeatZone.ZONEVIP, 120000.0);
        createSeatsForZone("B", 1, 10, SeatZone.ZONEVIP, 120000.0);

        createSeatsForZone("C", 1, 10, SeatZone.ZONEPLATEA, 75000.0);
        createSeatsForZone("D", 1, 10, SeatZone.ZONEPLATEA, 75000.0);
        createSeatsForZone("E", 1, 10, SeatZone.ZONEPLATEA, 75000.0);

        createSeatsForZone("F", 1, 10, SeatZone.ZONEGENERAL, 45000.0);
        createSeatsForZone("G", 1, 10, SeatZone.ZONEGENERAL, 45000.0);
        createSeatsForZone("H", 1, 10, SeatZone.ZONEGENERAL, 45000.0);
        createSeatsForZone("I", 1, 10, SeatZone.ZONEGENERAL, 45000.0);

        updateEventCounters();
        System.out.printf("[INFO] Inventario inicializado con %d sillas en 3 zonas (VIP, Platea, General).%n", seatsMap.size());
    }

    private void createSeatsForZone(String row, int startNum, int endNum, SeatZone zone, double price) {
        for (int num = startNum; num <= endNum; num++) {
            String seatId = String.format("%s-%d", row, num);
            Seat seat = new Seat(
                    seatId,
                    zone,
                    row,
                    num,
                    price,
                    SeatState.AVAILABLE,
                    "",
                    0L,
                    DEFAULT_LOCK_DURATION_SECONDS
            );
            seatsMap.put(seatId, seat);
        }
    }

    private boolean isLockExpired(Seat seat) {
        if (seat.state != SeatState.LOCKED) return false;
        long elapsedMillis = System.currentTimeMillis() - seat.lockTimestamp;
        return elapsedMillis >= seat.lockDurationSeconds * 1000L;
    }

    private void freeSeat(Seat seat) {
        seat.state = SeatState.AVAILABLE;
        seat.lockedByClientId = "";
        seat.lockTimestamp = 0L;
    }

    private void updateEventCounters() {
        int avail = 0;
        int locked = 0;
        int booked = 0;
        for (Seat s : seatsMap.values()) {
            if (s.state == SeatState.BOOKED) {
                booked++;
            } else if (s.state == SeatState.LOCKED && !isLockExpired(s)) {
                locked++;
            } else {
                avail++;
            }
        }
        eventInfo.totalSeats = seatsMap.size();
        eventInfo.availableSeats = avail;
        eventInfo.lockedSeats = locked;
        eventInfo.bookedSeats = booked;
    }

    private Seat findSeat(String seatId) throws SeatNotFoundException {
        Seat seat = seatId == null ? null : seatsMap.get(seatId);
        if (seat == null) {
            throw new SeatNotFoundException("Silla no encontrada en inventario: " + seatId);
        }
        return seat;
    }

    /**
     * Ice serializa el valor de retorno DESPUÉS de que el método termina (ya sin el monitor).
     * Por eso se devuelven copias: si se devolviera el objeto real, otro hilo podría
     * modificarlo mientras Ice lo está enviando por la red.
     */
    private Seat[] sortedCopies(List<Seat> seats) {
        seats.sort(Comparator.comparing((Seat s) -> s.row).thenComparingInt(s -> s.number));
        Seat[] result = new Seat[seats.size()];
        for (int i = 0; i < result.length; i++) {
            result[i] = seats.get(i).clone();
        }
        return result;
    }

    private String generateBookingCode() {
        String code;
        do {
            StringBuilder sb = new StringBuilder("RES-");
            for (int i = 0; i < 6; i++) {
                sb.append(CODE_CHARS.charAt(random.nextInt(CODE_CHARS.length())));
            }
            code = sb.toString();
        } while (!usedBookingCodes.add(code));
        return code;
    }

    // ------------------------------------------------------------------
    // Liberación automática de bloqueos vencidos (ejecutada cada segundo).
    // ------------------------------------------------------------------

    synchronized void releaseExpiredLocks() {
        for (Seat seat : seatsMap.values()) {
            if (isLockExpired(seat)) {
                System.out.printf("[LOCK-EXPIRED] El bloqueo de la silla %s (cliente %s) expiró. Liberando.%n",
                        seat.id, seat.lockedByClientId);
                freeSeat(seat);
            }
        }
    }

    // ------------------------------------------------------------------
    // Operaciones remotas
    // ------------------------------------------------------------------

    @Override
    public synchronized EventInfo getEventInfo(Current current) {
        updateEventCounters();
        return eventInfo.clone();
    }

    @Override
    public synchronized Seat[] getAllSeats(Current current) {
        return sortedCopies(new ArrayList<>(seatsMap.values()));
    }

    @Override
    public synchronized Seat[] getSeatsByZone(SeatZone zone, Current current) {
        List<Seat> list = new ArrayList<>();
        for (Seat s : seatsMap.values()) {
            if (s.zone == zone) {
                list.add(s);
            }
        }
        return sortedCopies(list);
    }

    @Override
    public synchronized Seat getSeat(String seatId, Current current) throws SeatNotFoundException {
        return findSeat(seatId).clone();
    }

    @Override
    public synchronized LockResult lockSeat(String seatId, String clientId, Current current)
            throws SeatNotFoundException, SeatNotAvailableException {

        Seat seat = findSeat(seatId);
        if (clientId == null || clientId.isEmpty()) {
            throw new SeatNotAvailableException("Se requiere un identificador de cliente para bloquear una silla.");
        }

        // Si estaba bloqueada pero expiró el tiempo de retención, liberarla
        if (isLockExpired(seat)) {
            System.out.printf("[LOCK-EXPIRED] El bloqueo de la silla %s expiró. Liberando.%n", seatId);
            freeSeat(seat);
        }

        // Validación de disponibilidad
        if (seat.state != SeatState.AVAILABLE) {
            if (seat.state == SeatState.LOCKED && clientId.equals(seat.lockedByClientId)) {
                // El mismo cliente renueva el bloqueo
                seat.lockTimestamp = System.currentTimeMillis();
                long expiresAt = seat.lockTimestamp + (seat.lockDurationSeconds * 1000L);
                return new LockResult(true, seatId, "Bloqueo renovado con éxito.", expiresAt);
            }
            throw new SeatNotAvailableException(String.format("La silla %s ya no se encuentra disponible (Estado: %s).", seatId, seat.state));
        }

        // Simulación de latencia de red / I/O en base de datos (No remover).
        // Ocurre dentro de la sección crítica: ningún otro hilo puede ver la silla
        // como AVAILABLE mientras este hilo todavía no la ha marcado como LOCKED.
        try {
            Thread.sleep(25);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }

        seat.state = SeatState.LOCKED;
        seat.lockedByClientId = clientId;
        seat.lockTimestamp = System.currentTimeMillis();
        seat.lockDurationSeconds = DEFAULT_LOCK_DURATION_SECONDS;

        long expiresAt = seat.lockTimestamp + (DEFAULT_LOCK_DURATION_SECONDS * 1000L);
        System.out.printf("[LOCK-OK] Silla %s bloqueada exitosamente para cliente: %s (expira en %ds)%n",
                seatId, clientId, DEFAULT_LOCK_DURATION_SECONDS);

        return new LockResult(true, seatId, "Silla bloqueada exitosamente.", expiresAt);
    }

    @Override
    public synchronized boolean releaseSeat(String seatId, String clientId, Current current) throws SeatNotFoundException {
        Seat seat = findSeat(seatId);

        // Solo puede liberar el cliente que la bloqueó o si ya expiró
        if (seat.state == SeatState.LOCKED) {
            if ((clientId != null && clientId.equals(seat.lockedByClientId)) || isLockExpired(seat)) {
                freeSeat(seat);
                System.out.printf("[RELEASE-OK] Silla %s liberada por cliente: %s%n", seatId, clientId);
                return true;
            }
        }
        return false;
    }

    @Override
    public synchronized BookingResult confirmBooking(String[] seatIds, String clientId, String customerName, String customerEmail, Current current)
            throws InvalidBookingException, BookingException {

        if (seatIds == null || seatIds.length == 0) {
            throw new InvalidBookingException("Debe seleccionar al menos una silla para completar la reserva.");
        }
        if (clientId == null || clientId.isEmpty()) {
            throw new InvalidBookingException("Se requiere un identificador de cliente.");
        }
        if (customerName == null || customerName.trim().isEmpty()) {
            throw new InvalidBookingException("El nombre del comprador es obligatorio.");
        }
        if (customerEmail == null || !customerEmail.trim().matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$")) {
            throw new InvalidBookingException("El correo electrónico del comprador es inválido.");
        }

        // Elimina ids repetidos para no cobrar dos veces la misma silla
        Set<String> uniqueIds = new LinkedHashSet<>();
        for (String id : seatIds) {
            uniqueIds.add(id);
        }

        double totalAmount = 0.0;
        List<Seat> validatedSeats = new ArrayList<>();

        // Paso 1: validar TODAS las sillas antes de modificar alguna.
        // Cada silla debe estar bloqueada por este mismo cliente y con el bloqueo vigente.
        for (String seatId : uniqueIds) {
            Seat seat = findSeat(seatId);
            if (seat.state == SeatState.BOOKED) {
                throw new BookingException("La silla " + seatId + " ya fue vendida definitivamente.");
            }
            if (seat.state != SeatState.LOCKED) {
                throw new LockExpiredException("La silla " + seatId + " no está retenida a su nombre. Selecciónela de nuevo.");
            }
            if (!clientId.equals(seat.lockedByClientId)) {
                throw new BookingException("La silla " + seatId + " se encuentra bloqueada por otro comprador.");
            }
            if (isLockExpired(seat)) {
                throw new LockExpiredException("El bloqueo temporal de la silla " + seatId + " ha expirado.");
            }
            totalAmount += seat.price;
            validatedSeats.add(seat);
        }

        // Paso 2: confirmar. Como todo el método es synchronized, la validación y el
        // cambio a BOOKED ocurren como una sola operación atómica (todo o nada).
        for (Seat s : validatedSeats) {
            s.state = SeatState.BOOKED;
            s.lockedByClientId = clientId;
        }

        String[] bookedIds = uniqueIds.toArray(new String[0]);
        String bookingCode = generateBookingCode();
        long now = System.currentTimeMillis();

        BookingRecord record = new BookingRecord(
                bookingCode,
                eventInfo.id,
                clientId,
                customerName.trim(),
                customerEmail.trim(),
                bookedIds,
                totalAmount,
                now
        );
        bookingsList.add(record);

        System.out.printf("[BOOKING-CONFIRMED] Código: %s | Cliente: %s (%s) | %d sillas | Total: $%,.0f COP%n",
                bookingCode, customerName, clientId, bookedIds.length, totalAmount);

        return new BookingResult(
                true,
                bookingCode,
                "Reserva confirmada con éxito. Disfrute del evento.",
                bookedIds,
                totalAmount,
                now
        );
    }

    @Override
    public synchronized Seat[] getMyLockedSeats(String clientId, Current current) {
        List<Seat> list = new ArrayList<>();
        if (clientId != null && !clientId.isEmpty()) {
            for (Seat s : seatsMap.values()) {
                if (s.state == SeatState.LOCKED && clientId.equals(s.lockedByClientId) && !isLockExpired(s)) {
                    list.add(s);
                }
            }
        }
        return sortedCopies(list);
    }

    @Override
    public synchronized BookingRecord[] getMyBookings(String clientId, Current current) {
        List<BookingRecord> list = new ArrayList<>();
        if (clientId != null && !clientId.isEmpty()) {
            for (BookingRecord b : bookingsList) {
                if (clientId.equals(b.clientId)) {
                    list.add(b.clone());
                }
            }
        }
        return list.toArray(new BookingRecord[0]);
    }

    @Override
    public synchronized void resetSeats(Current current) {
        initSeats();
        System.out.println("[RESET] Inventario y reservas reiniciadas a estado de fábrica.");
    }
}
