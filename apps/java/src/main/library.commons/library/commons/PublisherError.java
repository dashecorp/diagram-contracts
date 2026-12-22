package library.commons;

// Rule 9 and faces.md commons: the manifest does not list this event for the publisher.
public final class PublisherError extends RuntimeException {

    private static final long serialVersionUID = 1L;

    PublisherError(String message) {
        super(message);
    }
}
