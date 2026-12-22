package library.main;

import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;

// docs/architecture/faces.md "Java names": the adapter from the JDK's HttpHandler to the app's HTTP face.
public final class HttpExchangeAdapter implements HttpHandler {

    // docs/architecture/flows/place-on-hold.md "The HTTP route": a listener reads at most 65,536 bytes;
    // reading one byte more detects an oversized body before it reaches the route.
    private static final int MAX_REQUEST_BODY_BYTES = 65_536;
    private static final int REQUEST_BODY_READ_BYTES = MAX_REQUEST_BODY_BYTES + 1;
    private static final int STATUS_CONTENT_TOO_LARGE = 413;
    private static final String REQUEST_BODY_TOO_LARGE_REASON = "request body too large";
    private static final String REQUEST_BODY_TOO_LARGE_BODY =
        "{\"reason\":\"" + REQUEST_BODY_TOO_LARGE_REASON + "\"}";
    private static final String CONTENT_TYPE_HEADER = "Content-Type";
    private static final String JSON_CONTENT_TYPE = "application/json";
    private static final long NO_BODY_LENGTH = -1L;

    private final LibraryApp app;

    HttpExchangeAdapter(LibraryApp app) {
        this.app = app;
    }

    // docs/architecture/flows/place-on-hold.md "The HTTP route": read the method, raw path and UTF-8 body,
    // then answer an oversized body without reaching the route.
    @Override
    public void handle(HttpExchange exchange) throws IOException {
        try {
            String method = exchange.getRequestMethod();
            URI uri = exchange.getRequestURI();
            String path = uri.getRawPath();
            InputStream requestBody = exchange.getRequestBody();
            byte[] bodyBytes = requestBody.readNBytes(REQUEST_BODY_READ_BYTES);
            if (bodyBytes.length > MAX_REQUEST_BODY_BYTES) {
                writeResponse(exchange, requestBodyTooLarge());
                return;
            }
            String body = new String(bodyBytes, StandardCharsets.UTF_8);
            HttpResponse answer = app.http(new HttpRequest(method, path, body));
            writeResponse(exchange, answer);
        } finally {
            exchange.close();
        }
    }

    // docs/architecture/flows/place-on-hold.md "The HTTP route": a non-empty body is JSON with content
    // type application/json and its UTF-8 byte count; an empty body has no content type and length -1.
    private static void writeResponse(HttpExchange exchange, HttpResponse answer) throws IOException {
        byte[] bytes = answer.body().getBytes(StandardCharsets.UTF_8);
        if (bytes.length == 0) {
            exchange.sendResponseHeaders(answer.status(), NO_BODY_LENGTH);
        } else {
            Headers headers = exchange.getResponseHeaders();
            headers.set(CONTENT_TYPE_HEADER, JSON_CONTENT_TYPE);
            exchange.sendResponseHeaders(answer.status(), bytes.length);
            OutputStream responseBody = exchange.getResponseBody();
            responseBody.write(bytes);
        }
    }

    private static HttpResponse requestBodyTooLarge() {
        return new HttpResponse(STATUS_CONTENT_TOO_LARGE, REQUEST_BODY_TOO_LARGE_BODY);
    }
}
