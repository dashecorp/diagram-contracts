package library.tests.commons;

import library.commons.AggregateRootIsStale;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// The stale-aggregate error of the shared kernel (docs/architecture/faces.md#commons, docs/architecture/modules.md):
// what a store throws for a save from an old version (docs/runtime.md#concurrency-two-different-tests).
final class AggregateRootIsStaleTest {

    // Doc: docs/architecture/faces.md#commons (the errors the face names: a stale aggregate names the kind of aggregate
    // and its id) and docs/architecture/faces.md#java-names (Errors): the error is unchecked and keeps both texts.
    @Test
    @DisplayName("A stale-aggregate error names the kind of aggregate and its id")
    void aStaleAggregateErrorNamesTheKindOfAggregateAndItsId() {
        AggregateRootIsStale error = new AggregateRootIsStale("Book", "book-1");

        Assertions.assertInstanceOf(RuntimeException.class, error);
        Assertions.assertEquals("Book", error.aggregateType());
        Assertions.assertEquals("book-1", error.aggregateId());
    }
}
