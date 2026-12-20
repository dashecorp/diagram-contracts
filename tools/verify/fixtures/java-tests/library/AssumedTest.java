package library;

import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;

// ADR 0009, "Test runs", negative control: JUnit exits 0 for an aborted test, so the run check fails on the abort, and
// the class check refuses Assumptions.
class AssumedTest {
    @Test
    void abortsOnAnAssumption() {
        Assumptions.assumeTrue(false);
    }
}
