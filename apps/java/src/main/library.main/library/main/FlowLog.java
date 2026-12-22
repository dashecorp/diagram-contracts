package library.main;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;

// docs/adr/0009-java-gates.md "Flow recordings (G5)": the app's flow log writer is the only class
// that names a file type; it starts, appends to and reads a flow's log under java.
final class FlowLog {

    private static final String JAVA_DIRECTORY = "java";
    private static final String FLOW_SUFFIX = ".jsonl";
    private static final String EMPTY_LOG = "";

    private final String logDirectory;

    FlowLog(String logDirectory) {
        this.logDirectory = logDirectory;
    }

    void start(String flow) {
        try {
            Files.createDirectories(Path.of(logDirectory, JAVA_DIRECTORY));
            Files.writeString(
                    flowPath(flow),
                    EMPTY_LOG,
                    StandardOpenOption.CREATE,
                    StandardOpenOption.TRUNCATE_EXISTING,
                    StandardOpenOption.WRITE);
        } catch (IOException failure) {
            throw new UncheckedIOException(failure);
        }
    }

    void append(String flow, String record) {
        try {
            Files.writeString(
                    flowPath(flow),
                    record + "\n",
                    StandardOpenOption.APPEND);
        } catch (IOException failure) {
            throw new UncheckedIOException(failure);
        }
    }

    String read(String flow) {
        try {
            return Files.readString(flowPath(flow));
        } catch (IOException failure) {
            throw new UncheckedIOException(failure);
        }
    }

    private Path flowPath(String flow) {
        return Path.of(logDirectory, JAVA_DIRECTORY, flow + FLOW_SUFFIX);
    }
}
