import java.util.Arrays;
import java.util.List;

public final class Streams {
    private Streams() {
    }

    static void run(List<Integer> values) {
        values.parallelStream();
        values.stream().parallel();
        Arrays.parallelSort(new int[0]);
    }

    @Override
    @SuppressWarnings("removal")
    protected void finalize() {
    }
}
