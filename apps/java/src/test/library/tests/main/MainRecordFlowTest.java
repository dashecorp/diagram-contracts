package library.tests.main;

import java.util.List;
import library.main.LibraryApp;
import library.main.LibraryDependencies;
import library.main.LibraryMain;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// docs/verification/flow-recordings.md: LibraryApp.recordFlow(flow) starts the log of one flow; main's own FlowLog
// writer is the only code that touches a file. The tests see the log through LibraryApp.flowLogText(flow), a test seam
// (docs/architecture/faces.md#main) that reads the flow's log and fails when that flow was not recorded. They use
// directories of their own (MainRig.ownFlowLogs), never the shared java directory the compare step reads. The texts
// of recordFlow's errors are not contract (D113); the tests check that it fails.
final class MainRecordFlowTest {

    // Doc: docs/verification/flow-recordings.md#reading-a-flow-recording: a recording writes one record per message,
    // with the keys of the table (flow, seq from 1, sender actor, receiver, kind call, name as the diagram writes it,
    // publication null for a call); docs/verification/flow-recordings.md#how-the-evidence-is-produced: starting a
    // recording creates the log empty, and starting it again empties it. AddBook is setup and its line is not pinned:
    // the add-book-instance diagram starts at AddBookInstance.
    @Test
    @DisplayName("G5: recordFlow creates its flow's log empty at once, records AddBookInstance as one call, and empties the log when the flow is recorded again")
    void g5RecordFlowCreatesItsFlowsLogEmptyAtOnceRecordsAddBookInstanceAsOneCallAndEmptiesTheLogWhenTheFlowIsRecordedAgain() {
        try (MainRig rig = MainRig.open(MainRig.ownFlowLogs("record-flow"))) {
            rig.app.recordFlow("add-book-instance");
            Assertions.assertEquals("", rig.app.flowLogText("add-book-instance"));

            rig.addCopy("0321125215", "Circulating", "branch-1");
            String log = rig.app.flowLogText("add-book-instance");
            Assertions.assertFalse(log.isEmpty());
            String addInstance = lineNamed(log, "AddBookInstance");
            for (String field : List.of(
                "\"flow\":\"add-book-instance\"",
                "\"sender\":\"actor\"",
                "\"receiver\":\"catalogue\"",
                "\"kind\":\"call\"",
                "\"publication\":null")) {
                Assertions.assertTrue(addInstance.contains(field), field + " in " + addInstance);
            }

            rig.app.recordFlow("add-book-instance");
            Assertions.assertEquals("", rig.app.flowLogText("add-book-instance"));
        }
    }

    // Doc: docs/architecture/faces.md#main: recordFlow without a log directory fails.
    @Test
    @DisplayName("G5: recordFlow fails without a flow log directory")
    void g5RecordFlowFailsWithoutAFlowLogDirectory() {
        try (LibraryApp unlogged = LibraryMain.create(
            new LibraryDependencies(":memory:", ":memory:", new StillClock(0L), new NumberedIds(), null))) {
            Assertions.assertThrows(RuntimeException.class, () -> unlogged.recordFlow("add-book-instance"));
        }
    }

    // Doc: docs/architecture/faces.md#main: a flow name matches ^[a-z][a-z0-9-]*$, and any other fails.
    @Test
    @DisplayName("G5: recordFlow fails for a name that is not a flow name")
    void g5RecordFlowFailsForANameThatIsNotAFlowName() {
        try (MainRig rig = MainRig.open(MainRig.ownFlowLogs("flow-name"))) {
            for (String name : List.of("../add-book-instance", "Add-Book-Instance", "1-add-book", "add_book", "")) {
                Assertions.assertThrows(RuntimeException.class, () -> rig.app.recordFlow(name), name);
            }
            rig.app.recordFlow("a1-b2");
            Assertions.assertEquals("", rig.app.flowLogText("a1-b2"));
        }
    }

    private static String lineNamed(String log, String name) {
        for (String line : log.split("\n")) {
            if (line.contains("\"name\":\"" + name + "\"")) {
                return line;
            }
        }
        throw new AssertionError("no record named " + name + " in " + log);
    }
}
