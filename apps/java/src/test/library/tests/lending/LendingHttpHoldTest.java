package library.tests.lending;

import java.util.List;
import library.commons.DomainEvent;
import library.lending.patron.Hold;
import library.lending.patron.PatronId;
import library.lending.patron.PatronType;
import library.lending.patronprofile.HoldHttpAnswer;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// S23 (docs/java-reference/README.md) at lending's face: "Place a hold over HTTP" (docs/architecture/faces.md#lending)
// is Lending.placeHttpHold(patronId, body), which takes the route's patron id and the request body as text and gives
// the answer of docs/architecture/flows/place-on-hold.md#the-http-route. Lending runs alone here, so a copy becomes
// available by handing the book component its event, and events are read from the rig's recording outbox. Main's
// tests check the same answers through the route with its path and method (D116). The reason bodies are asserted
// verbatim (D113).
final class LendingHttpHoldTest {

    private static final String NOT_AN_OBJECT = "body must be a JSON object";
    private static final String HOLD_DAYS = "holdDays must be a whole number from 1 to 365";

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: 200 when the hold was placed, with an empty body;
    // the hold is the PlaceOnHold command's (final state of the flow page: the patron has the hold, and
    // BookPlacedOnHold is published with the end the clock's time plus the days).
    @Test
    @DisplayName("S23: placeHttpHold answers 200 with an empty body, and the hold is placed and published")
    void s23PlaceHttpHoldAnswers200WithAnEmptyBodyAndTheHoldIsPlacedAndPublished() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            HoldHttpAnswer answer = rig.lending.placeHttpHold(patron.value(), holdBody("book-1", "3"));

            Assertions.assertEquals(new HoldHttpAnswer(200, ""), answer);
            List<DomainEvent> placed = rig.eventsOfType("BookPlacedOnHold");
            Assertions.assertEquals(1, placed.size());
            Assertions.assertEquals(
                LendingRig.placedPayload("book-1", patron.value(), "branch-1", LendingRig.tillAfter(3)),
                placed.get(0).payload());
            Assertions.assertEquals(
                List.of(new Hold(LendingRig.book("book-1"), LendingRig.branch("branch-1"), LendingRig.tillAfter(3))),
                rig.lending.patronHolds(patron));
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: 422 when the copy or a policy rejects the hold
    // (checks 3 to 8), with that check's reason as the body. Check 3 (a copy lending does not know is not available)
    // and check 5 (a Regular patron on a restricted copy) each publish their BookHoldFailed and store no hold.
    @Test
    @DisplayName("S23: placeHttpHold answers 422 with the reason when the copy or a policy rejects the hold")
    void s23PlaceHttpHoldAnswers422WithTheReasonWhenTheCopyOrAPolicyRejectsTheHold() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1", "Restricted", "branch-1");
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            HoldHttpAnswer unavailable = rig.lending.placeHttpHold(patron.value(), holdBody("no-such-book", "3"));
            HoldHttpAnswer restricted = rig.lending.placeHttpHold(patron.value(), holdBody("book-1", "3"));

            Assertions.assertEquals(new HoldHttpAnswer(422, "{\"reason\":\"book is not available\"}"), unavailable);
            Assertions.assertEquals(
                new HoldHttpAnswer(422, "{\"reason\":\"Regular patrons cannot hold restricted books\"}"), restricted);
            Assertions.assertEquals(2, rig.eventsOfType("BookHoldFailed").size());
            Assertions.assertEquals(0, rig.eventsOfType("BookPlacedOnHold").size());
            Assertions.assertTrue(rig.lending.patronHolds(patron).isEmpty());
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: 404 when the patron does not exist, with the body
    // {"reason":"patron not found"}; check 2 publishes nothing (#checks-and-reasons).
    @Test
    @DisplayName("S23: placeHttpHold answers 404 with the reason for a patron lending does not know, and publishes nothing")
    void s23PlaceHttpHoldAnswers404WithTheReasonForAPatronLendingDoesNotKnowAndPublishesNothing() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");

            HoldHttpAnswer answer = rig.lending.placeHttpHold("no-such-patron", holdBody("book-1", "3"));

            Assertions.assertEquals(new HoldHttpAnswer(404, "{\"reason\":\"patron not found\"}"), answer);
            Assertions.assertTrue(rig.events().isEmpty());
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: each 400 row of the table with its reason, and
    // the order of the checks: the patron id, then the body as JSON, any unknown field, bookId text, libraryBranchId
    // text, numberOfDays type, the blank checks of bookId and libraryBranchId, then the hold's checks (check 1, the
    // whole number from 1 to 365, comes before check 2, the patron exists). Each request below is refused by the
    // first of those checks it fails; several fail a later check too. Nothing is stored or published.
    @Test
    @DisplayName("S23: placeHttpHold answers 400 with the documented reason for each malformed request, in the documented order")
    void s23PlaceHttpHoldAnswers400WithTheDocumentedReasonForEachMalformedRequestInTheDocumentedOrder() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            String patron = rig.createPatron(PatronType.REGULAR).value();
            String valid = holdBody("book-1", "3");
            List<Malformed> malformed = List.of(
                new Malformed(" ", "not json", "patronId must not be empty"),
                new Malformed("", valid, "patronId must not be empty"),
                new Malformed(patron, "not json", NOT_AN_OBJECT),
                new Malformed(patron, "", NOT_AN_OBJECT),
                new Malformed(patron, "[]", NOT_AN_OBJECT),
                new Malformed(patron, "\"text\"", NOT_AN_OBJECT),
                new Malformed(patron, "null", NOT_AN_OBJECT),
                new Malformed(patron, "7", NOT_AN_OBJECT),
                new Malformed(patron, "{\"bookId\":\"book-1\",\"libraryBranchId\":\"branch-1\",}", NOT_AN_OBJECT),
                new Malformed(patron, valid + " x", NOT_AN_OBJECT),
                new Malformed(patron, "{'bookId':'book-1','libraryBranchId':'branch-1'}", NOT_AN_OBJECT),
                new Malformed(patron, "{\"bookId\":\"bo\\qk-1\",\"libraryBranchId\":\"branch-1\"}", NOT_AN_OBJECT),
                new Malformed(patron, holdBody("book-1", "03"), NOT_AN_OBJECT),
                new Malformed(patron, holdBody("book-1", "NaN"), NOT_AN_OBJECT),
                new Malformed(patron, "{\"extra\":true}", "unknown field: extra"),
                new Malformed(
                    patron,
                    "{\"bookId\":\"book-1\",\"libraryBranchId\":\"branch-1\",\"extra\":{\"a\":[1,2.5e3,{\"b\":null}],\"c\":false}}",
                    "unknown field: extra"),
                new Malformed(patron, "{}", "bookId must be a string"),
                new Malformed(patron, "{\"bookId\":7,\"libraryBranchId\":7}", "bookId must be a string"),
                new Malformed(patron, "{\"bookId\":null,\"libraryBranchId\":\"branch-1\"}", "bookId must be a string"),
                new Malformed(patron, "{\"bookId\":\"book-1\"}", "libraryBranchId must be a string"),
                new Malformed(
                    patron,
                    "{\"bookId\":\"book-1\",\"libraryBranchId\":true,\"numberOfDays\":\"3\"}",
                    "libraryBranchId must be a string"),
                new Malformed(
                    patron,
                    "{\"bookId\":\" \",\"libraryBranchId\":\"branch-1\",\"numberOfDays\":\"3\"}",
                    "numberOfDays must be a number or null"),
                new Malformed(patron, holdBody("book-1", "true"), "numberOfDays must be a number or null"),
                new Malformed(patron, holdBody("book-1", "[3]"), "numberOfDays must be a number or null"),
                new Malformed(
                    patron,
                    "{\"bookId\":\" \",\"libraryBranchId\":\" \",\"numberOfDays\":0}",
                    "bookId must not be empty"),
                new Malformed(
                    patron,
                    "{\"bookId\":\"book-1\",\"libraryBranchId\":\" \",\"numberOfDays\":0}",
                    "libraryBranchId must not be empty"),
                new Malformed(patron, holdBody("book-1", "0"), HOLD_DAYS),
                new Malformed(patron, holdBody("book-1", "-1"), HOLD_DAYS),
                new Malformed(patron, holdBody("book-1", "1.5"), HOLD_DAYS),
                new Malformed(patron, holdBody("book-1", "366"), HOLD_DAYS),
                new Malformed(patron, holdBody("book-1", "200000000"), HOLD_DAYS),
                new Malformed(patron, holdBody("book-1", "1e30"), HOLD_DAYS),
                new Malformed("no-such-patron", holdBody("book-1", "0"), HOLD_DAYS));

            for (Malformed request : malformed) {
                HoldHttpAnswer answer = rig.lending.placeHttpHold(request.patronId(), request.body());
                Assertions.assertEquals(
                    new HoldHttpAnswer(400, "{\"reason\":\"" + request.reason() + "\"}"), answer, request.body());
            }

            Assertions.assertEquals(List.of("PatronCreated"), rig.eventTypes());
            Assertions.assertTrue(rig.lending.patronHolds(LendingRig.patron(patron)).isEmpty());
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: leaving out numberOfDays, or sending null, is an
    // open-ended hold (check 8 lets a researcher place one); a number such as 2.0 counts as the whole number 2, and
    // the value is the JSON number's own, so 1e2 is 100. A patron's holds are listed by copy id (faces.md#lending).
    @Test
    @DisplayName("S23: placeHttpHold reads a missing or null numberOfDays as open-ended, and 2.0 and 1e2 as whole numbers")
    void s23PlaceHttpHoldReadsAMissingOrNullNumberOfDaysAsOpenEndedAnd20And1e2AsWholeNumbers() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            rig.addBook("book-2");
            rig.addBook("book-3");
            rig.addBook("book-4");
            PatronId patron = rig.createPatron(PatronType.RESEARCHER);
            HoldHttpAnswer placed = new HoldHttpAnswer(200, "");

            Assertions.assertEquals(
                placed,
                rig.lending.placeHttpHold(patron.value(), "{\"bookId\":\"book-1\",\"libraryBranchId\":\"branch-1\"}"));
            Assertions.assertEquals(placed, rig.lending.placeHttpHold(patron.value(), holdBody("book-2", "null")));
            Assertions.assertEquals(placed, rig.lending.placeHttpHold(patron.value(), holdBody("book-3", "2.0")));
            Assertions.assertEquals(placed, rig.lending.placeHttpHold(patron.value(), holdBody("book-4", "1e2")));

            Assertions.assertEquals(
                List.of(
                    new Hold(LendingRig.book("book-1"), LendingRig.branch("branch-1"), null),
                    new Hold(LendingRig.book("book-2"), LendingRig.branch("branch-1"), null),
                    new Hold(LendingRig.book("book-3"), LendingRig.branch("branch-1"), LendingRig.tillAfter(2)),
                    new Hold(LendingRig.book("book-4"), LendingRig.branch("branch-1"), LendingRig.tillAfter(100))),
                rig.lending.patronHolds(patron));
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: libraryBranchId is validated and not used:
    // lending takes the hold's branch from its own copy of the book.
    @Test
    @DisplayName("S23: placeHttpHold validates libraryBranchId and places the hold at the copy's own branch")
    void s23PlaceHttpHoldValidatesLibraryBranchIdAndPlacesTheHoldAtTheCopysOwnBranch() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1", "Circulating", "branch-1");
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            HoldHttpAnswer answer = rig.lending.placeHttpHold(
                patron.value(), "{\"bookId\":\"book-1\",\"libraryBranchId\":\"branch-9\",\"numberOfDays\":3}");

            Assertions.assertEquals(new HoldHttpAnswer(200, ""), answer);
            Assertions.assertEquals(
                List.of(new Hold(LendingRig.book("book-1"), LendingRig.branch("branch-1"), LendingRig.tillAfter(3))),
                rig.lending.patronHolds(patron));
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: the body is JSON text as its grammar defines it:
    // whitespace may stand between tokens and a string may hold escapes (here the escape of the letter o, so the copy
    // is book-1); the fields may come in any order.
    @Test
    @DisplayName("S23: placeHttpHold reads the body as JSON text, with whitespace between tokens and escapes in a string")
    void s23PlaceHttpHoldReadsTheBodyAsJsonTextWithWhitespaceBetweenTokensAndEscapesInAString() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            String body = " {\n\t\"numberOfDays\" : 3 ,\r\n  \"libraryBranchId\" : \"branch-1\" ,"
                + " \"bookId\" : \"bo\\u006fk-1\"\n} \n";

            HoldHttpAnswer answer = rig.lending.placeHttpHold(patron.value(), body);

            Assertions.assertEquals(new HoldHttpAnswer(200, ""), answer);
            Assertions.assertEquals(
                List.of(new Hold(LendingRig.book("book-1"), LendingRig.branch("branch-1"), LendingRig.tillAfter(3))),
                rig.lending.patronHolds(patron));
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: when a field appears more than once in the body,
    // the last one counts. The first bookId below names a copy lending does not know and the first numberOfDays is no
    // number; the last of each is valid, so the hold is placed on book-1 for 3 days.
    @Test
    @DisplayName("S23: placeHttpHold takes the last of a field that appears more than once")
    void s23PlaceHttpHoldTakesTheLastOfAFieldThatAppearsMoreThanOnce() {
        try (LendingRig rig = LendingRig.open()) {
            rig.addBook("book-1");
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            String body = "{\"bookId\":\"no-such-book\",\"numberOfDays\":\"3\",\"bookId\":\"book-1\","
                + "\"libraryBranchId\":\"branch-1\",\"numberOfDays\":3}";

            HoldHttpAnswer answer = rig.lending.placeHttpHold(patron.value(), body);

            Assertions.assertEquals(new HoldHttpAnswer(200, ""), answer);
            Assertions.assertEquals(
                List.of(new Hold(LendingRig.book("book-1"), LendingRig.branch("branch-1"), LendingRig.tillAfter(3))),
                rig.lending.patronHolds(patron));
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: in a body the reason is a JSON string, so a
    // quotation mark in an unknown field's name is escaped. JSON allows two spellings of that escape, and which one
    // is used is not contract.
    @Test
    @DisplayName("S23: placeHttpHold writes a reason as a JSON string, escaping a quotation mark in a field name")
    void s23PlaceHttpHoldWritesAReasonAsAJsonStringEscapingAQuotationMarkInAFieldName() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            HoldHttpAnswer answer = rig.lending.placeHttpHold(patron.value(), "{\"a\\\"b\":1}");

            Assertions.assertEquals(400, answer.status());
            boolean escaped = answer.body().equals("{\"reason\":\"unknown field: a\\\"b\"}")
                || answer.body().equals("{\"reason\":\"unknown field: a\\u0022b\"}");
            Assertions.assertTrue(escaped, answer.body());
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: deep nesting never changes the status and no depth
    // makes the route fail: the body below nests an unknown field 100000 levels deep, which is an unknown field or,
    // where the reader bounds the depth, not valid JSON. Both are 400, so only the status is asserted.
    @Test
    @DisplayName("S23: placeHttpHold answers 400 for a body nested 100000 levels deep, and does not fail")
    void s23PlaceHttpHoldAnswers400ForABodyNested100000LevelsDeepAndDoesNotFail() {
        try (LendingRig rig = LendingRig.open()) {
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            String body = "{\"extra\":" + "[".repeat(100_000) + "]".repeat(100_000) + "}";

            HoldHttpAnswer answer = rig.lending.placeHttpHold(patron.value(), body);

            Assertions.assertEquals(400, answer.status());
        }
    }

    // The body of a hold request with the original's field names; numberOfDays is JSON text, so a test can send 3,
    // 1.5, null or "3" (a string).
    private static String holdBody(String bookId, String numberOfDays) {
        return "{\"bookId\":\"" + bookId + "\",\"libraryBranchId\":\"branch-1\",\"numberOfDays\":" + numberOfDays + "}";
    }

    private record Malformed(String patronId, String body, String reason) {}
}
