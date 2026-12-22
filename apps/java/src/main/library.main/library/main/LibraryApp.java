package library.main;

import com.sun.net.httpserver.HttpHandler;
import java.util.List;
import library.catalogue.Catalogue;
import library.catalogue.CatalogueDatabase;
import library.commons.Dispatcher;
import library.commons.OutboxStore;
import library.lending.Lending;
import library.lending.LendingDatabase;
import library.lending.patronprofile.HoldHttpAnswer;

// docs/architecture/faces.md "main": the application's faces, drain, HTTP face and close.
public final class LibraryApp implements AutoCloseable {

    private static final int MAX_DRAIN_PASSES = 100;
    private static final String HOLD_METHOD = "POST";
    private static final String PROFILES_SEGMENT = "profiles";
    private static final String HOLDS_SEGMENT = "holds";
    private static final String PATH_SEPARATOR = "/";
    private static final int HOLD_ROUTE_SEGMENT_COUNT = 3;
    private static final int HOLD_ROUTE_SPLIT_PARTS = HOLD_ROUTE_SEGMENT_COUNT + 1;
    private static final int STATUS_NOT_FOUND = 404;
    private static final int STATUS_METHOD_NOT_ALLOWED = 405;
    private static final String NOT_FOUND_REASON = "route not found";
    private static final String METHOD_NOT_ALLOWED_REASON = "method not allowed";
    private static final String NOT_FOUND_BODY =
        "{\"reason\":\"" + NOT_FOUND_REASON + "\"}";
    private static final String METHOD_NOT_ALLOWED_BODY =
        "{\"reason\":\"" + METHOD_NOT_ALLOWED_REASON + "\"}";

    private final Catalogue catalogue;
    private final Lending lending;
    private final Dispatcher dispatcher;
    private final CatalogueDatabase catalogueDatabase;
    private final LendingDatabase lendingDatabase;
    private final List<OutboxStore> outboxes;

    LibraryApp(
        Catalogue catalogue,
        Lending lending,
        Dispatcher dispatcher,
        CatalogueDatabase catalogueDatabase,
        LendingDatabase lendingDatabase,
        List<OutboxStore> outboxes) {
        this.catalogue = catalogue;
        this.lending = lending;
        this.dispatcher = dispatcher;
        this.catalogueDatabase = catalogueDatabase;
        this.lendingDatabase = lendingDatabase;
        this.outboxes = outboxes;
    }

    public Catalogue catalogue() {
        return catalogue;
    }

    public Lending lending() {
        return lending;
    }

    // docs/architecture/faces.md "main" and docs/runtime.md "Draining the outbox": drain both outboxes
    // with the dispatcher's passes, allowing 100 passes before giving up.
    public void drain() {
        Drain.untilSettled(() -> dispatcher.dispatchOnce(), outboxes, MAX_DRAIN_PASSES);
    }

    // docs/architecture/flows/place-on-hold.md "The HTTP route": only the hold route exists; another path
    // is 404 and another method on it is 405.
    public HttpResponse http(HttpRequest request) {
        if (!matchesHoldRoute(request.path())) {
            return notFound();
        }
        if (!HOLD_METHOD.equals(request.method())) {
            return methodNotAllowed();
        }
        return placeHold(patronIdFrom(request.path()), request.body());
    }

    // docs/architecture/faces.md "Java names": adapt the HTTP face for a listener through its own class.
    public HttpHandler httpHandler() {
        return new HttpExchangeAdapter(this);
    }

    // docs/architecture/faces.md "main": close releases both databases and nothing else.
    @Override
    public void close() {
        lendingDatabase.close();
        catalogueDatabase.close();
    }

    // docs/architecture/flows/place-on-hold.md "The HTTP route": exactly three segments,
    // /profiles/{patronId}/holds, with a non-empty patron id.
    private boolean matchesHoldRoute(String path) {
        String[] segments = path.split(PATH_SEPARATOR, -1);
        return segments.length == HOLD_ROUTE_SPLIT_PARTS
            && segments[0].isEmpty()
            && PROFILES_SEGMENT.equals(segments[1])
            && !segments[2].isEmpty()
            && HOLDS_SEGMENT.equals(segments[3]);
    }

    // docs/architecture/flows/place-on-hold.md "The HTTP route": the patron id is the segment as sent,
    // neither decoded nor trimmed here.
    private String patronIdFrom(String path) {
        String[] segments = path.split(PATH_SEPARATOR, -1);
        return segments[2];
    }

    // docs/architecture/flows/place-on-hold.md "The HTTP route": the answer of the hold command becomes
    // the response's status and body.
    private HttpResponse placeHold(String patronId, String body) {
        HoldHttpAnswer answer = lending.placeHttpHold(patronId, body);
        return new HttpResponse(answer.status(), answer.body());
    }

    private HttpResponse notFound() {
        return new HttpResponse(STATUS_NOT_FOUND, NOT_FOUND_BODY);
    }

    private HttpResponse methodNotAllowed() {
        return new HttpResponse(STATUS_METHOD_NOT_ALLOWED, METHOD_NOT_ALLOWED_BODY);
    }
}
