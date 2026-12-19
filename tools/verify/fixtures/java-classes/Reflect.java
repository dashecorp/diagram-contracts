public final class Reflect {
    private Reflect() {
    }

    @SuppressWarnings("deprecation")
    static void run() throws Exception {
        Class.forName("a");
        Object.class.getMethod("a").invoke(null);
        Object.class.getField("a").set(null, null);
        Object.class.getDeclaredField("a").setAccessible(true);
        Object.class.getConstructor();
        Object.class.getDeclaredConstructor();
        Object.class.getDeclaredMethod("a");
        Object.class.newInstance();
    }
}
