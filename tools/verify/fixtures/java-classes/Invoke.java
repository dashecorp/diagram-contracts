import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodType;

public final class Invoke {
    private Invoke() {
    }

    static void target() {
    }

    static void run() throws Throwable {
        MethodHandle handle = MethodHandles.lookup().findStatic(Invoke.class, "target", MethodType.methodType(void.class));
        handle.invokeExact();
    }
}
