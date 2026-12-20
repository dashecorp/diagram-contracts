package library;

import org.junit.jupiter.api.Disabled;
import org.junit.jupiter.api.Test;

// ADR 0009, "Test runs", negative control: JUnit exits 0 for a disabled test, so the run check fails on its skip, and
// the class check refuses the annotation.
class SkippedTest {
    @Disabled
    @Test
    void neverRuns() {
    }
}
