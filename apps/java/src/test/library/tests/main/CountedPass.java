package library.tests.main;

import java.util.function.IntSupplier;

// Lead-owned test double for one dispatch pass (Node and C# CountingDispatcher): every pass reports the same number
// of deliveries, and the passes are counted.
final class CountedPass implements IntSupplier {

    private final int delivered;
    private int calls;

    CountedPass(int delivered) {
        this.delivered = delivered;
    }

    @Override
    public int getAsInt() {
        calls++;
        return delivered;
    }

    int calls() {
        return calls;
    }
}
