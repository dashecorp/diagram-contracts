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

    static void more() throws Exception {
        System.getProperty("a");
        Integer.getInteger("a");
        Long.getLong("a");
        Boolean.getBoolean("a");
        ProcessHandle.current();
        new java.io.ObjectInputStream(null);
        new java.io.ObjectOutputStream(null);
        Host.class.getResourceAsStream("a");
        Host.class.getResource("a");
        Thread.currentThread().getThreadGroup();
    }
}
