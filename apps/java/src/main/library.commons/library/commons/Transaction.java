package library.commons;

import java.util.function.Supplier;

// Faces.md commons and DirectTransaction: the module transaction port.
public interface Transaction {

    <T> T call(Supplier<T> work);

    void run(Runnable work);
}
