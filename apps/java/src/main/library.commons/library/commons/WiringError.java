package library.commons;

import java.util.List;

// Rule 1 and faces.md commons: wiring lists every difference between handlers and manifests.
public final class WiringError extends RuntimeException {

    private static final long serialVersionUID = 1L;

    private final transient List<String> problems;

    WiringError(List<String> problems) {
        super(String.join("; ", problems));
        this.problems = List.copyOf(problems);
    }

    public List<String> problems() {
        return problems;
    }
}
