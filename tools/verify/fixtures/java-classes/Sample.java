public final class Sample {
    private Sample() {
    }

    static Runnable task(String name) {
        return () -> System.out.println("hello " + name);
    }
}
