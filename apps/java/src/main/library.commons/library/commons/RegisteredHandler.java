package library.commons;

import java.util.function.Consumer;

// Faces.md commons: a registered handler keeps its registration plus the handler itself.
public record RegisteredHandler(
        String handlerId,
        String module,
        String component,
        String type,
        Consumer<DomainEvent> handler) {
}
