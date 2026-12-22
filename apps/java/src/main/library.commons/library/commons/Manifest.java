package library.commons;

import java.util.List;
import java.util.Map;

// Events.md and faces.md commons: the events each component publishes and handles.
public record Manifest(
        Map<String, List<String>> publishes,
        Map<String, List<String>> handles) {
}
