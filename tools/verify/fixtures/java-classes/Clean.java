import java.util.List;

public final class Clean {
    private Clean() {
    }

    record Point(int x, int y) {
    }

    static String describe(List<Point> points, String label) {
        Runnable task = () -> { };
        task.run();
        return label + points.size() + new Point(1, 2);
    }
}
