package library.lending.patronprofile.web;

import java.util.List;

// docs/architecture/flows/place-on-hold.md "The HTTP route": a JSON object holds its fields in order.
record JsonObject(List<JsonField> fields) implements JsonValue {
}
