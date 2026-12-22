package library.main;

import com.sun.net.httpserver.HttpHandler;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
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
    private final FlowLog flowLog;
    private final FlowLogRecorder recorder;
    private final Set<String> recordedFlows = new HashSet<>();

    LibraryApp(
        Catalogue catalogue,
        Lending lending,
        Dispatcher dispatcher,
        CatalogueDatabase catalogueDatabase,
        LendingDatabase lendingDatabase,
        List<OutboxStore> outboxes,
        FlowLog flowLog,
        FlowLogRecorder recorder) {
        this.catalogue = catalogue;
        this.lending = lending;
        this.dispatcher = dispatcher;
        this.catalogueDatabase = catalogueDatabase;
        this.lendingDatabase = lendingDatabase;
        this.outboxes = outboxes;
        this.flowLog = flowLog;
        this.recorder = recorder;
    }

    public Catalogue catalogue() {
        return catalogue;
    }

    public Lending lending() {
        return lending;
    }

    // docs/architecture/faces.md "main": recordFlow starts a flow's log and switches recording to it.
    public void recordFlow(String flow) {
        if (flowLog == null) {
            throw new IllegalStateException("no flow log directory");
        }
        requireFlowName(flow);
        flowLog.start(flow);
        recorder.startFlow(flow);
        recordedFlows.add(flow);
    }

    // docs/architecture/faces.md "main": the test seam reads a flow's log and refuses an unrecorded flow.
    public String flowLogText(String flow) {
        if (!recordedFlows.contains(flow)) {
            throw new IllegalStateException("flow was not recorded: " + flow);
        }
        return flowLog.read(flow);
    }

    // docs/architecture/faces.md "main" and docs/runtime.md "Draining the outbox": drain both outboxes
    // with the dispatcher's passes, allowing 100 passes before giving up.
    public void drain() {
        Drain.untilSettled(() -> dispatcher.dispatchOnce(), outboxes, MAX_DRAIN_PASSES);
    }

    // docs/architecture/flows/place-on-hold.md "The HTTP route": only the hold route exists; another path
    // is 404 and another method on it is 405.
    public HttpResponse http(HttpRequest request) {
        Optional<String> patronId = holdPatronId(request.path());
        if (patronId.isEmpty()) {
            return notFound();
        }
        if (!HOLD_METHOD.equals(request.method())) {
            return methodNotAllowed();
        }
        return placeHold(patronId.get(), request.body());
    }

    // docs/architecture/faces.md "Java names": adapt the HTTP face for a listener through its own class.
    public HttpHandler httpHandler() {
        return new HttpExchangeAdapter(this);
    }

    // docs/architecture/faces.md "main": close stops flow recording, then releases both databases.
    @Override
    public void close() {
        recorder.stop();
        lendingDatabase.close();
        catalogueDatabase.close();
    }

    // docs/adr/0009-java-gates.md "Flow recordings (G5)": a flow name is a lower-case letter then
    // lower-case letters, digits and hyphens; the check is character by character before any file.
    private static void requireFlowName(String flow) {
        if (flow == null || flow.isEmpty()) {
            throw new IllegalArgumentException("invalid flow name");
        }
        char first = flow.charAt(0);
        if (first < 'a' || first > 'z') {
            throw new IllegalArgumentException("invalid flow name: " + flow);
        }
        for (int position = 1; position < flow.length(); position++) {
            char character = flow.charAt(position);
            boolean letter = character >= 'a' && character <= 'z';
            boolean digit = character >= '0' && character <= '9';
            if (!letter && !digit && character != '-') {
                throw new IllegalArgumentException("invalid flow name: " + flow);
            }
        }
    }

    // docs/architecture/flows/place-on-hold.md "The HTTP route": exactly three segments,
    // /profiles/{patronId}/holds, with a non-empty patron id; the path is split once for both checks.
    private Optional<String> holdPatronId(String path) {
        String[] segments = path.split(PATH_SEPARATOR, -1);
        if (segments.length != HOLD_ROUTE_SPLIT_PARTS
                || !segments[0].isEmpty()
                || !PROFILES_SEGMENT.equals(segments[1])
                || segments[2].isEmpty()
                || !HOLDS_SEGMENT.equals(segments[3])) {
            return Optional.empty();
        }
        return Optional.of(segments[2]);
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
