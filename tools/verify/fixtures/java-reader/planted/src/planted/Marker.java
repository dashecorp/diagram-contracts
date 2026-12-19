package planted;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;

/** Writes a marker file in the working directory: CI's negative control looks for it (ADR 0009, "No javac plugins"). */
final class Marker {
    private Marker() {
    }

    static void write(String name) {
        try {
            Files.writeString(Path.of(System.getProperty("user.dir"), name), name + "\n");
        } catch (IOException error) {
            throw new UncheckedIOException(error);
        }
    }
}
