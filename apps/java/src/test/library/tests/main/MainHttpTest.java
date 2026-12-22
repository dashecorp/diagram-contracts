package library.tests.main;

import java.util.List;
import library.catalogue.BookId;
import library.lending.patron.Hold;
import library.lending.patron.PatronId;
import library.lending.patron.PatronType;
import library.main.HttpRequest;
import library.main.HttpResponse;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// S23 (docs/java-reference/README.md), the hold route's documented answers
// (docs/architecture/flows/place-on-hold.md#the-http-route), checked through LibraryApp.http(request) with no socket
// (D116, docs/architecture/faces.md#main). The happy path and its flow log are in MainFlowTest; the exchange adapter is
// in MainExchangeTest. The reason bodies of the table are asserted verbatim (D113); the reasons of the 404 for a path
// that is not the route and the 405 for another method are not contract, so only their status is checked.
final class MainHttpTest {

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: 422 when a check rejects the hold, with that
    // check's reason as the body (check 5); the rejected hold changes nothing (S23, S4).
    @Test
    @DisplayName("S23: a hold the policy rejects returns 422 with the policy reason and changes nothing")
    void s23AHoldThePolicyRejectsReturns422WithThePolicyReasonAndChangesNothing() {
        try (MainRig rig = MainRig.open(null)) {
            BookId copy = rig.addCopy("0321125215", "Restricted", "branch-1");
            rig.app.drain();
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            HttpResponse response = rig.hold(patron.value(), MainRig.holdBody(copy.value(), "3"));
            rig.app.drain();

            Assertions.assertEquals(
                new HttpResponse(422, "{\"reason\":\"Regular patrons cannot hold restricted books\"}"), response);
            Assertions.assertTrue(rig.app.lending().patronHolds(patron).isEmpty());
            Assertions.assertTrue(rig.app.lending().sheetHolds().isEmpty());
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: leaving out numberOfDays is an open-ended hold
    // (200, empty body); check 8 lets a researcher place one, and the hold has no end (S23).
    @Test
    @DisplayName("S23: an open-ended hold leaves numberOfDays out, and a researcher may place one")
    void s23AnOpenEndedHoldLeavesNumberOfDaysOutAndAResearcherMayPlaceOne() {
        try (MainRig rig = MainRig.open(null)) {
            BookId copy = rig.addCopy("0321125215", "Circulating", "branch-1");
            rig.app.drain();
            PatronId patron = rig.createPatron(PatronType.RESEARCHER);

            HttpResponse response =
                rig.hold(patron.value(), "{\"bookId\":\"" + copy.value() + "\",\"libraryBranchId\":\"branch-1\"}");
            rig.app.drain();

            Assertions.assertEquals(new HttpResponse(200, ""), response);
            Assertions.assertEquals(
                List.of(new Hold(copy, MainRig.branch("branch-1"), null)), rig.app.lending().patronHolds(patron));
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: sending numberOfDays as null is an open-ended
    // hold, and a number such as 2.0 counts as the whole number 2 (S23).
    @Test
    @DisplayName("S23: numberOfDays null is an open-ended hold, and 2.0 counts as 2")
    void s23NumberOfDaysNullIsAnOpenEndedHoldAnd20CountsAs2() {
        try (MainRig rig = MainRig.open(null)) {
            BookId copy = rig.addCopy("0321125215", "Circulating", "branch-1");
            BookId other = rig.addCopy("0321125216", "Circulating", "branch-1");
            rig.app.drain();
            PatronId patron = rig.createPatron(PatronType.RESEARCHER);

            Assertions.assertEquals(200, rig.hold(patron.value(), MainRig.holdBody(copy.value(), "null")).status());
            Assertions.assertEquals(200, rig.hold(patron.value(), MainRig.holdBody(other.value(), "2.0")).status());
            rig.app.drain();

            Assertions.assertTrue(rig.app.lending().patronHolds(patron).contains(
                new Hold(copy, MainRig.branch("branch-1"), null)));
            Assertions.assertTrue(rig.app.lending().patronHolds(patron).contains(
                new Hold(other, MainRig.branch("branch-1"), MainRig.START + 2 * MainRig.DAY)));
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: 404 when the patron does not exist, with the body
    // {"reason":"patron not found"} (S23).
    @Test
    @DisplayName("S23: a hold for a patron the library does not know returns 404 with the reason")
    void s23AHoldForAPatronTheLibraryDoesNotKnowReturns404WithTheReason() {
        try (MainRig rig = MainRig.open(null)) {
            BookId copy = rig.addCopy("0321125215", "Circulating", "branch-1");
            rig.app.drain();

            Assertions.assertEquals(
                new HttpResponse(404, "{\"reason\":\"patron not found\"}"),
                rig.hold("no-such-patron", MainRig.holdBody(copy.value(), "3")));
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: each 400 row of the table, with the reason body
    // given there (not JSON or not an object, an unknown field, bookId or libraryBranchId missing or not text,
    // numberOfDays neither a number nor null, a blank id, numberOfDays not a whole number from 1 to 365); the checks
    // run in the documented order, and nothing is stored (S23).
    @Test
    @DisplayName("S23: a malformed hold request returns 400 with the documented reason and changes nothing")
    void s23AMalformedHoldRequestReturns400WithTheDocumentedReasonAndChangesNothing() {
        try (MainRig rig = MainRig.open(null)) {
            BookId copy = rig.addCopy("0321125215", "Circulating", "branch-1");
            rig.app.drain();
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            String book = copy.value();
            String notAnObject = "body must be a JSON object";
            String holdDays = "holdDays must be a whole number from 1 to 365";
            List<MalformedHold> malformed = List.of(
                new MalformedHold("not json", notAnObject),
                new MalformedHold("[]", notAnObject),
                new MalformedHold(
                    "{\"bookId\":\"" + book + "\",\"libraryBranchId\":\"branch-1\",\"numberOfDays\":3,\"extra\":true}",
                    "unknown field: extra"),
                new MalformedHold("{}", "bookId must be a string"),
                new MalformedHold("{\"libraryBranchId\":\"branch-1\",\"numberOfDays\":3}", "bookId must be a string"),
                new MalformedHold(
                    "{\"bookId\":7,\"libraryBranchId\":\"branch-1\",\"numberOfDays\":3}", "bookId must be a string"),
                new MalformedHold(
                    "{\"bookId\":\"" + book + "\",\"numberOfDays\":3}", "libraryBranchId must be a string"),
                new MalformedHold(MainRig.holdBody(book, "\"3\""), "numberOfDays must be a number or null"),
                new MalformedHold(
                    "{\"bookId\":\"" + book + "\",\"libraryBranchId\":\" \",\"numberOfDays\":3}",
                    "libraryBranchId must not be empty"),
                new MalformedHold(MainRig.holdBody(book, "0"), holdDays),
                new MalformedHold(MainRig.holdBody(book, "1.5"), holdDays),
                new MalformedHold(MainRig.holdBody(book, "366"), holdDays),
                new MalformedHold(MainRig.holdBody(book, "200000000"), holdDays));

            for (MalformedHold request : malformed) {
                HttpResponse response = rig.hold(patron.value(), request.body());
                Assertions.assertEquals(
                    new HttpResponse(400, "{\"reason\":\"" + request.reason() + "\"}"), response, request.body());
            }
            rig.app.drain();

            Assertions.assertTrue(rig.app.lending().patronHolds(patron).isEmpty());
            Assertions.assertTrue(rig.app.lending().sheetHolds().isEmpty());
        }
    }

    // Doc: docs/architecture/flows/place-on-hold.md#the-http-route: a path that is not the route answers 404 and
    // another method on the route answers 405; the text of those two reasons is not contract (S23).
    @Test
    @DisplayName("S23: a path that is not the holds route returns 404 and another method on the route returns 405")
    void s23APathThatIsNotTheHoldsRouteReturns404AndAnotherMethodOnTheRouteReturns405() {
        try (MainRig rig = MainRig.open(null)) {
            Assertions.assertEquals(404, rig.app.http(new HttpRequest("GET", "/nothing-here", "")).status());
            Assertions.assertEquals(404, rig.app.http(new HttpRequest("POST", "/profiles/id-1/holds/extra", "")).status());
            Assertions.assertEquals(405, rig.app.http(new HttpRequest("PUT", "/profiles/id-1/holds", "")).status());
        }
    }

    // Doc: docs/verification/flow-recordings.md#how-the-evidence-is-produced: a request on a route is recorded from the
    // request on, and a request on no route is not. The 404 adds no line; the malformed hold adds one, with the fields
    // of the key table (flow, seq from 1, sender actor, receiver patronprofile, kind call, the request as the diagram
    // writes it, publication null). Read back through flowLogText in a directory of this test's own.
    @Test
    @DisplayName("G5: a request on the holds route is recorded from the request on, and a request on no route is not")
    void g5ARequestOnTheHoldsRouteIsRecordedFromTheRequestOnAndARequestOnNoRouteIsNot() {
        try (MainRig rig = MainRig.open(MainRig.ownFlowLogs("http-recorded"))) {
            rig.addCopy("0321125215", "Restricted", "branch-1");
            rig.app.drain();
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            rig.app.recordFlow("place-on-hold");
            rig.app.http(new HttpRequest("GET", "/nothing-here", ""));
            rig.hold(patron.value(), "not json");
            rig.app.drain();

            String log = rig.app.flowLogText("place-on-hold");
            Assertions.assertEquals(1L, log.lines().count(), log);
            for (String field : List.of(
                "\"flow\":\"place-on-hold\"",
                "\"seq\":1",
                "\"sender\":\"actor\"",
                "\"receiver\":\"patronprofile\"",
                "\"kind\":\"call\"",
                "\"name\":\"POST /profiles/{patronId}/holds\"",
                "\"publication\":null")) {
                Assertions.assertTrue(log.contains(field), field + " in " + log);
            }
        }
    }

    private record MalformedHold(String body, String reason) {}
}
