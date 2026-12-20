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

// S23 (docs/java-reference/README.md), built so far as J07-3: LibraryApp.http(request) serves POST
// /profiles/{patronId}/holds with the original's body fields, and the status codes of F7 (200 on success with an empty
// body, 422 with the policy's reason, 404 for an unknown patron or route, 405 for another method, 400 for malformed
// input). The happy path and its flow log are in MainFlowTest. There is no socket test: the sandbox has no loopback.
// The exchange adapter is in MainExchangeTest.
final class MainHttpTest {

    // A JSON object whose only key is reason, with some text: the exact text is the use case's.
    private static final String REASON_BODY = "\\{\"reason\":\"[^\"]+\"\\}";

    // C# (exempt, D-2) / Node lending/patronprofile.test.ts J07-3: a Regular patron's hold on a restricted copy
    // returns 422 with the policy's reason and changes nothing.
    @Test
    @DisplayName("S23/J07-3: a hold the policy rejects returns 422 with the policy reason and changes nothing")
    void s23J073AHoldThePolicyRejectsReturns422WithThePolicyReasonAndChangesNothing() {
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

    // Node lending/patronprofile.test.ts J07-3: leaving numberOfDays out is an open-ended hold, which a researcher may
    // place; the hold has no end (till null).
    @Test
    @DisplayName("S23/J07-3: an open-ended hold leaves numberOfDays out, and a researcher may place one")
    void s23J073AnOpenEndedHoldLeavesNumberOfDaysOutAndAResearcherMayPlaceOne() {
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

    // Node lending/patronprofile.test.ts J07-3: a patron id the library does not know returns 404 with the reason.
    @Test
    @DisplayName("S23/J07-3: a hold for a patron the library does not know returns 404")
    void s23J073AHoldForAPatronTheLibraryDoesNotKnowReturns404() {
        try (MainRig rig = MainRig.open(null)) {
            BookId copy = rig.addCopy("0321125215", "Circulating", "branch-1");
            rig.app.drain();

            Assertions.assertEquals(
                new HttpResponse(404, "{\"reason\":\"patron not found\"}"),
                rig.hold("id-999", MainRig.holdBody(copy.value(), "3")));
        }
    }

    // Node lending/patronprofile.test.ts J07-3: thirteen malformed bodies (not JSON, not an object, a missing or empty
    // or non-text field, numberOfDays 0, 1.5, 366, 200000000 or a string, and an extra field) each return 400 with a
    // body that is exactly {"reason":"<some text>"}; nothing is stored.
    @Test
    @DisplayName("S23/J07-3: a malformed hold request returns 400 with a reason and changes nothing")
    void s23J073AMalformedHoldRequestReturns400WithAReasonAndChangesNothing() {
        try (MainRig rig = MainRig.open(null)) {
            BookId copy = rig.addCopy("0321125215", "Circulating", "branch-1");
            rig.app.drain();
            PatronId patron = rig.createPatron(PatronType.REGULAR);
            String book = copy.value();
            List<String> malformed = List.of(
                "not json",
                "[]",
                "{}",
                "{\"libraryBranchId\":\"branch-1\",\"numberOfDays\":3}",
                "{\"bookId\":\"" + book + "\",\"numberOfDays\":3}",
                "{\"bookId\":\"" + book + "\",\"libraryBranchId\":\"\",\"numberOfDays\":3}",
                "{\"bookId\":7,\"libraryBranchId\":\"branch-1\",\"numberOfDays\":3}",
                MainRig.holdBody(book, "0"),
                MainRig.holdBody(book, "1.5"),
                MainRig.holdBody(book, "366"),
                MainRig.holdBody(book, "200000000"),
                MainRig.holdBody(book, "\"3\""),
                "{\"bookId\":\"" + book + "\",\"libraryBranchId\":\"branch-1\",\"numberOfDays\":3,\"extra\":true}");

            for (String body : malformed) {
                HttpResponse response = rig.hold(patron.value(), body);
                Assertions.assertEquals(400, response.status(), body);
                Assertions.assertTrue(response.body().matches(REASON_BODY), body);
            }
            rig.app.drain();

            Assertions.assertTrue(rig.app.lending().patronHolds(patron).isEmpty());
            Assertions.assertTrue(rig.app.lending().sheetHolds().isEmpty());
        }
    }

    // Node lending/patronprofile.test.ts J07-3: an unknown route, a path with an extra segment and a path with an empty
    // patron id return 404; another method on the holds route returns 405.
    @Test
    @DisplayName("S23/J07-3: an unknown route returns 404 and another method on the holds route returns 405")
    void s23J073AnUnknownRouteReturns404AndAnotherMethodOnTheHoldsRouteReturns405() {
        try (MainRig rig = MainRig.open(null)) {
            Assertions.assertEquals(404, rig.app.http(new HttpRequest("GET", "/nothing-here", "")).status());
            Assertions.assertEquals(404, rig.app.http(new HttpRequest("POST", "/profiles/id-1/holds/extra", "")).status());
            Assertions.assertEquals(404, rig.app.http(new HttpRequest("POST", "/profiles//holds", "")).status());
            Assertions.assertEquals(405, rig.app.http(new HttpRequest("PUT", "/profiles/id-1/holds", "")).status());
        }
    }

    // Node lending/patronprofile.test.ts J07-3: only a request that reaches the holds route is recorded, from the
    // request on: the 404 is not, the malformed hold is (one line, it never reached the patron). Read back through
    // flowLogText in a directory of this test's own.
    @Test
    @DisplayName("S23/J07-3: only a request on a route is recorded, from the request on")
    void s23J073OnlyARequestOnARouteIsRecordedFromTheRequestOn() {
        try (MainRig rig = MainRig.open("/tmp/flow-log-main-http-recorded")) {
            rig.addCopy("0321125215", "Restricted", "branch-1");
            rig.app.drain();
            PatronId patron = rig.createPatron(PatronType.REGULAR);

            rig.app.recordFlow("place-on-hold");
            rig.app.http(new HttpRequest("GET", "/nothing-here", ""));
            rig.hold(patron.value(), "not json");
            rig.app.drain();

            Assertions.assertEquals(
                "{\"flow\":\"place-on-hold\",\"seq\":1,\"sender\":\"actor\",\"receiver\":\"patronprofile\","
                    + "\"kind\":\"call\",\"name\":\"POST /profiles/{patronId}/holds\",\"publication\":null}\n",
                rig.app.flowLogText("place-on-hold"));
        }
    }
}
