package library;

import java.lang.module.Configuration;
import java.lang.module.ModuleFinder;
import java.lang.module.ModuleReference;
import java.lang.module.ResolvedModule;
import java.net.URISyntaxException;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Collectors;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.Test;

// ADR 0009, "Test runs": the lead's smoke test, the first pinned Java test. It runs under the fixed JUnit command in
// CI's jdk job, with the main output on the class path before the test output (out/main/<module>...:out/test).
class SkeletonTest {

    // The skeleton's four modules, as the compiled module-info classes in out/main (next to this class's own
    // out/test), resolve against the boot layer of the test run: their requires are the modules diagram's edges, and
    // every module they name is there.
    @Test
    void theAppModulesResolveAgainstTheTestRunsBootLayer() throws URISyntaxException {
        Path tests = Path.of(SkeletonTest.class.getProtectionDomain().getCodeSource().getLocation().toURI());
        ModuleFinder app = ModuleFinder.of(tests.resolveSibling("main"));
        Set<String> found = app.findAll().stream().map(ModuleReference::descriptor).map(descriptor -> descriptor.name())
            .collect(Collectors.toCollection(TreeSet::new));
        Assertions.assertEquals(Set.of("library.catalogue", "library.commons", "library.lending", "library.main"), found);
        Configuration graph = ModuleLayer.boot().configuration().resolve(app, ModuleFinder.of(), Set.of("library.main"));
        Set<String> resolved = graph.modules().stream().map(ResolvedModule::name).collect(Collectors.toCollection(TreeSet::new));
        Assertions.assertEquals(found, resolved);
    }

    // D27 and the review's first-run probe: the pinned sqlite-jdbc, a named module on the module path, opens the
    // reviewed in-memory URL with the pinned native library and reports the reviewed SQLite version.
    @Test
    void thePinnedSqliteJdbcOpensAnInMemoryDatabase() throws SQLException {
        try (Connection connection = DriverManager.getConnection("jdbc:sqlite::memory:")) {
            Assertions.assertEquals("org.xerial.sqlitejdbc", connection.getClass().getModule().getName());
            try (Statement statement = connection.createStatement()) {
                try (ResultSet row = statement.executeQuery("select sqlite_version()")) {
                    Assertions.assertTrue(row.next());
                    Assertions.assertEquals("3.54.1", row.getString(1));
                }
            }
        }
    }
}
