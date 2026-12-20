package library.main;

import java.nio.file.Files;
import java.nio.file.Path;

final class Reader {
    private Reader() {
    }

    static boolean seen(Path file) {
        return Files.exists(file);
    }
}
