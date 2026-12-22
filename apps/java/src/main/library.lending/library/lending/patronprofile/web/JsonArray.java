package library.lending.patronprofile.web;

import java.util.List;

// docs/architecture/flows/place-on-hold.md "The HTTP route": a JSON array holds its values in order.
record JsonArray(List<JsonValue> items) implements JsonValue {
}
