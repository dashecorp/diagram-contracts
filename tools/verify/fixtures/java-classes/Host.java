public final class Host {
    private Host() {
    }

    static void run() {
        System.exit(0);
        System.getenv("a");
        System.getProperties();
        System.setProperties(null);
        System.setProperty("a", "b");
        System.clearProperty("a");
        System.setOut(null);
        System.setErr(null);
        System.load("a");
        System.loadLibrary("a");
        Runtime runtime = Runtime.getRuntime();
        runtime.exit(0);
        runtime.halt(0);
        runtime.load("a");
        runtime.loadLibrary("a");
    }
}
