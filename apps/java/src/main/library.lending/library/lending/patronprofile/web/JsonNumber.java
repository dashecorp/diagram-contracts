package library.lending.patronprofile.web;

// docs/architecture/flows/place-on-hold.md "The HTTP route": a JSON number holds its own value as a double.
record JsonNumber(double value) implements JsonValue {
}
