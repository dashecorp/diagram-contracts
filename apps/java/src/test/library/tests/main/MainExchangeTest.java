package library.tests.main;

import com.sun.net.httpserver.HttpHandler;
import java.io.IOException;
import library.catalogue.BookId;
import library.lending.patron.PatronId;
import library.lending.patron.PatronType;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// S23 (J07-3), the part Node tests on a real socket: LibraryApp.httpHandler() is the HttpHandler an HttpServer context
// would use. It reads the request body, calls http(...), sends the status with sendResponseHeaders, sets Content-Type
// to application/json when the body is not empty, and writes the body. Here it is called with a RecordedExchange over
// in-memory streams, because the sandbox has no loopback; the listener itself is not tested.
final class MainExchangeTest {

    // Node lending/patronprofile.test.ts J07-3 (socket test, first request): the valid hold is answered 200 with an
    // empty body.
    @Test
    @DisplayName("S23/J07-3: the holds route is served through an exchange, 200 with an empty body")
    void s23J073TheHoldsRouteIsServedThroughAnExchange200WithAnEmptyBody() throws IOException {
        try (MainRig rig = MainRig.open(null)) {
            BookId copy = rig.addCopy("0321125215", "Circulating", "branch-1");
            rig.app.drain();
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            HttpHandler handler = rig.app.httpHandler();
            RecordedExchange exchange = new RecordedExchange(
                "POST", "/profiles/" + patron.value() + "/holds", MainRig.holdBody(copy.value(), "3"));

            handler.handle(exchange);
            rig.app.drain();

            Assertions.assertEquals(200, exchange.status());
            Assertions.assertEquals("", exchange.bodyText());
            Assertions.assertEquals(1, rig.app.lending().patronHolds(patron).size());
        }
    }

    // Node lending/patronprofile.test.ts J07-3 (socket test, second request): the same hold again is answered 422 with
    // Content-Type application/json and the reason as the body.
    @Test
    @DisplayName("S23/J07-3: a rejected hold is served through an exchange as 422 with a JSON content type and the reason")
    void s23J073ARejectedHoldIsServedThroughAnExchangeAs422WithAJsonContentTypeAndTheReason() throws IOException {
        try (MainRig rig = MainRig.open(null)) {
            BookId copy = rig.addCopy("0321125215", "Circulating", "branch-1");
            rig.app.drain();
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            Assertions.assertEquals(200, rig.hold(patron.value(), MainRig.holdBody(copy.value(), "3")).status());
            rig.app.drain();
            HttpHandler handler = rig.app.httpHandler();
            RecordedExchange exchange = new RecordedExchange(
                "POST", "/profiles/" + patron.value() + "/holds", MainRig.holdBody(copy.value(), "3"));

            handler.handle(exchange);

            Assertions.assertEquals(422, exchange.status());
            Assertions.assertEquals("application/json", exchange.header("Content-Type"));
            Assertions.assertEquals("{\"reason\":\"patron already holds this book\"}", exchange.bodyText());
        }
    }
}
