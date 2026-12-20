package library;

import org.junit.jupiter.api.Test;

// ADR 0009, "Test runs", negative control: native access is granted to org.xerial.sqlitejdbc only, so loading its
// library from a test class (the unnamed module) throws IllegalCallerException under --illegal-native-access=deny,
// although java.library.path holds it. The class check refuses System.loadLibrary too.
class NativeTest {
    @Test
    void loadsTheDriversLibraryDirectly() {
        System.loadLibrary("sqlitejdbc");
    }
}
