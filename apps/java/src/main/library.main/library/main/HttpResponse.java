package library.main;

// docs/architecture/flows/place-on-hold.md "The HTTP route": the answer's status and body text.
public record HttpResponse(int status, String body) {
}
