package library.lending.patronprofile.web;

// docs/architecture/flows/place-on-hold.md "The HTTP route": a JSON string holds its decoded text.
record JsonString(String text) implements JsonValue {
}
