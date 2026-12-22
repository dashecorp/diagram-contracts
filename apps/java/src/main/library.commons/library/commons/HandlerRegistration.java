package library.commons;

// Faces.md commons: a handler registration names its module, component and event type.
public record HandlerRegistration(String handlerId, String module, String component, String type) {
}
