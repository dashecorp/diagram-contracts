package library.lending.patron.web;

import java.nio.channels.AsynchronousCloseException;

public final class PatronRoutes {
    private PatronRoutes() {
    }

    static boolean closed(Exception error) {
        return error instanceof AsynchronousCloseException;
    }
}
