package library.main;

// docs/architecture/flows/place-on-hold.md "The HTTP route": the request's method, path as sent and body text.
public record HttpRequest(String method, String path, String body) {
}
