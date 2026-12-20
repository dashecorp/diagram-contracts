package library;

import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.Test;

// ADR 0009, "Test runs", negative control: a failing test turns the run red (the J02 lesson).
class FailingTest {
    @Test
    void failsOnPurpose() {
        Assertions.assertEquals(1, 2);
    }
}
