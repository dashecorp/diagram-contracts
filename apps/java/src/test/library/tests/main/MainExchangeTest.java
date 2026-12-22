package library.tests.main;

import com.sun.net.httpserver.HttpHandler;
import java.io.IOException;
import library.catalogue.BookId;
import library.lending.patron.PatronId;
import library.lending.patron.PatronType;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// S23 (docs/architecture/flows/place-on-hold.md#the-http-route), the part that needs an exchange: LibraryApp.httpHandler()
// adapts the HTTP face to the JDK's HttpHandler (docs/architecture/faces.md#java-names). Here it is called with a
// RecordedExchange over in-memory streams, because the sandbox has no loopback (D116); the listener itself is not tested.
final class MainExchangeTest {

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: 200 when the hold was placed, with an empty body
    // (S23).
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

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: 422 with the reason of check 4, "patron already
    // holds this book", as a body sent with content type application/json (S23). The second request comes before
    // anything is delivered: after a drain the copy would be on hold in lending, and check 3 ("book is not
    // available") would answer first.
    @Test
    @DisplayName("S23/J07-3: a rejected hold is served through an exchange as 422 with a JSON content type and the reason")
    void s23J073ARejectedHoldIsServedThroughAnExchangeAs422WithAJsonContentTypeAndTheReason() throws IOException {
        try (MainRig rig = MainRig.open(null)) {
            BookId copy = rig.addCopy("0321125215", "Circulating", "branch-1");
            rig.app.drain();
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            Assertions.assertEquals(200, rig.hold(patron.value(), MainRig.holdBody(copy.value(), "3")).status());
            HttpHandler handler = rig.app.httpHandler();
            RecordedExchange exchange = new RecordedExchange(
                "POST", "/profiles/" + patron.value() + "/holds", MainRig.holdBody(copy.value(), "3"));

            handler.handle(exchange);

            Assertions.assertEquals(422, exchange.status());
            Assertions.assertEquals("application/json", exchange.header("Content-Type"));
            Assertions.assertEquals("{\"reason\":\"patron already holds this book\"}", exchange.bodyText());
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: a listener reads at most 65536 bytes of a request
    // body; a larger body is answered 413 with the reason "request body too large" and never reaches the route. A body
    // of exactly 65536 bytes reaches it (here it is no JSON, so the route answers 400).
    @Test
    @DisplayName("S23/J07-3: a request body over 65536 bytes is answered 413 through an exchange, and one of 65536 bytes reaches the route")
    void s23J073ARequestBodyOver65536BytesIsAnswered413ThroughAnExchangeAndOneOf65536BytesReachesTheRoute()
        throws IOException {
        try (MainRig rig = MainRig.open(null)) {
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            HttpHandler handler = rig.app.httpHandler();
            String path = "/profiles/" + patron.value() + "/holds";
            RecordedExchange atTheLimit = new RecordedExchange("POST", path, "x".repeat(65_536));
            RecordedExchange overTheLimit = new RecordedExchange("POST", path, "x".repeat(65_537));

            handler.handle(atTheLimit);
            handler.handle(overTheLimit);

            Assertions.assertEquals(400, atTheLimit.status());
            Assertions.assertEquals("{\"reason\":\"body must be a JSON object\"}", atTheLimit.bodyText());
            Assertions.assertEquals(413, overTheLimit.status());
            Assertions.assertEquals("application/json", overTheLimit.header("Content-Type"));
            Assertions.assertEquals("{\"reason\":\"request body too large\"}", overTheLimit.bodyText());
        }
    }
}
