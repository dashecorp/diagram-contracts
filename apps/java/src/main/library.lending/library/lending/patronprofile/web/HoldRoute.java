package library.lending.patronprofile.web;

import library.commons.FlowMessage;
import library.commons.FlowRecorder;
import library.commons.JsonText;
import library.commons.Result;
import library.lending.patron.BookPlacedOnHold;
import library.lending.patron.HoldRejection;
import library.lending.patron.PlaceOnHoldInput;
import library.lending.patron.PlaceOnHoldRejection;
import library.lending.patron.RejectedHoldInput;
import library.lending.patronprofile.HoldHttpAnswer;
import library.lending.patronprofile.PlaceHold;

// docs/architecture/flows/place-on-hold.md "The HTTP route": the route reads the request, places
// the hold through the port, and answers with the table's status and reason body.
public final class HoldRoute {

    private static final int STATUS_OK = 200;
    private static final int STATUS_BAD_REQUEST = 400;
    private static final int STATUS_NOT_FOUND = 404;
    private static final int STATUS_UNPROCESSABLE = 422;

    private static final String EMPTY_BODY = "";
    private static final String PATRON_NOT_FOUND = "patron not found";
    private static final String PATRONPROFILE = "patronprofile";
    private static final String HOLD_REQUEST = "POST /profiles/{patronId}/holds";

    private final PlaceHold placeHoldPort;
    private final HoldRequestReader reader;
    private final FlowRecorder recorder;

    public HoldRoute(PlaceHold placeHoldPort, FlowRecorder recorder) {
        this.placeHoldPort = placeHoldPort;
        this.reader = new HoldRequestReader();
        this.recorder = recorder;
    }

    // docs/adr/0009-java-gates.md "Flow recordings (G5)": record the request as it reaches the
    // route, before its patron id or body is checked.
    public HoldHttpAnswer handle(String patronId, String body) {
        recorder.record(FlowMessage.callFromActor(PATRONPROFILE, HOLD_REQUEST));
        Result<HoldRequest, String> reading = readRequest(patronId, body);
        if (!reading.isOk()) {
            return refusal(STATUS_BAD_REQUEST, reading.error());
        }
        return placeHold(reading.value());
    }

    private Result<HoldRequest, String> readRequest(String patronId, String body) {
        return reader.read(patronId, body);
    }

    private HoldHttpAnswer placeHold(HoldRequest request) {
        Result<BookPlacedOnHold, PlaceOnHoldRejection> result = placeHoldPort.placeOnHold(
                new PlaceOnHoldInput(
                        request.patronId(), request.bookId(), request.holdDays()));
        if (result.isOk()) {
            return new HoldHttpAnswer(STATUS_OK, EMPTY_BODY);
        }
        return answerRejection(result.error());
    }

    private HoldHttpAnswer answerRejection(PlaceOnHoldRejection rejection) {
        return switch (rejection) {
            case RejectedHoldInput rejected -> refusal(
                    STATUS_BAD_REQUEST, rejected.error().message());
            case HoldRejection holdRejection -> {
                String reason = holdRejection.reason();
                if (reason.equals(PATRON_NOT_FOUND)) {
                    yield refusal(STATUS_NOT_FOUND, reason);
                }
                yield refusal(STATUS_UNPROCESSABLE, reason);
            }
        };
    }

    private HoldHttpAnswer refusal(int status, String reason) {
        return new HoldHttpAnswer(status, "{\"reason\":" + JsonText.quote(reason) + "}");
    }
}
