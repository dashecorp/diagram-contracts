package library.lending.patronprofile.web;

// docs/architecture/flows/place-on-hold.md "The HTTP route": the reader reports text the JSON
// grammar refuses through this type alone, so no other illegal argument is taken for invalid JSON.
final class InvalidJsonException extends IllegalArgumentException {

    private static final long serialVersionUID = 1L;
}
