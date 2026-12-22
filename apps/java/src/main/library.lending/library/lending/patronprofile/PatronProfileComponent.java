package library.lending.patronprofile;

import library.commons.FlowRecorder;
import library.lending.patronprofile.web.HoldRoute;

// docs/architecture/faces.md "lending" and docs/architecture/flows/place-on-hold.md "The HTTP route":
// the profile's entry point wires its web route and offers only the route's answer.
public final class PatronProfileComponent {

    private final HoldRoute route;

    private PatronProfileComponent(HoldRoute route) {
        this.route = route;
    }

    public static PatronProfileComponent create(PlaceHold placeHold, FlowRecorder recorder) {
        return new PatronProfileComponent(new HoldRoute(placeHold, recorder));
    }

    public HoldHttpAnswer placeHttpHold(String patronId, String body) {
        return route.handle(patronId, body);
    }
}
