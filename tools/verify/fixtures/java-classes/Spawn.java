import java.lang.foreign.Arena;
import java.util.ServiceLoader;

public final class Spawn {
    private Spawn() {
    }

    static void run() throws Exception {
        new ProcessBuilder("a");
        Runtime.getRuntime().exec(new String[] {"a"});
        ServiceLoader.load(Runnable.class);
        ClassLoader.getSystemClassLoader();
        Arena.ofConfined();
        new ClassLoader() {
            Class<?> define(byte[] bytes) {
                return defineClass(null, bytes, 0, bytes.length);
            }
        };
    }
}
