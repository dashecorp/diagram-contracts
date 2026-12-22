package library.lending.patronprofile.web;

// docs/architecture/flows/place-on-hold.md "The HTTP route": JSON text has one of these value kinds.
sealed interface JsonValue permits
        JsonObject, JsonArray, JsonString, JsonNumber, JsonBoolean, JsonNull {
}
