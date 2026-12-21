package library.tests.main;

import library.main.LibraryApp;
import library.main.LibraryDependencies;
import library.main.LibraryMain;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// G5 (docs/verification/flow-recordings.md, D21, D50): LibraryApp.recordFlow(flow) starts the log of one flow; main's
// own FlowLog writer is the only code that touches a file. The tests see the log through LibraryApp.flowLogText(flow),
// which reads back <flowLogDirectory>/java/<flow>.jsonl and throws when that file does not exist. They use directories
// of their own under /tmp, never the shared one CI compares.
final class MainRecordFlowTest {

    // C# MainTests / Node main.test.ts G5/F5: the log exists and is empty as soon as the flow is recorded (flowLogText
    // would throw if it did not exist), one command is then one exact line in the format flows.ts reads, and
    // recording the flow again empties the log.
    @Test
    @DisplayName("G5/F5: recordFlow creates its flow's log empty at once, and empties it again when the flow is recorded again")
    void g5F5RecordFlowCreatesItsFlowsLogEmptyAtOnceAndEmptiesItAgainWhenTheFlowIsRecordedAgain() {
        try (MainRig rig = MainRig.open("/tmp/flow-log-main-record-flow")) {
            rig.app.recordFlow("add-book-instance");
            Assertions.assertEquals("", rig.app.flowLogText("add-book-instance"));

            rig.addBook("0321125215");
            Assertions.assertEquals(
                "{\"flow\":\"add-book-instance\",\"seq\":1,\"sender\":\"actor\",\"receiver\":\"catalogue\","
                    + "\"kind\":\"call\",\"name\":\"AddBook\",\"publication\":null}\n",
                rig.app.flowLogText("add-book-instance"));

            rig.app.recordFlow("add-book-instance");
            Assertions.assertEquals("", rig.app.flowLogText("add-book-instance"));
        }
    }

    // C# MainTests / Node main.test.ts G5: without a flow log directory recordFlow throws; with one, a name that is
    // not a flow name (here one that would leave the directory) is refused with its own message.
    @Test
    @DisplayName("G5: recordFlow throws without a flowLog, and for a name that is not a flow name")
    void g5RecordFlowThrowsWithoutAFlowLogAndForANameThatIsNotAFlowName() {
        try (LibraryApp unlogged = LibraryMain.create(
            new LibraryDependencies(":memory:", ":memory:", new StillClock(0L), new NumberedIds(), null))) {
            IllegalStateException missing =
                Assertions.assertThrowsExactly(IllegalStateException.class, () -> unlogged.recordFlow("add-book-instance"));
            Assertions.assertEquals("recordFlow needs a flow log directory", missing.getMessage());
        }

        try (MainRig rig = MainRig.open("/tmp/flow-log-main-flow-name")) {
            IllegalArgumentException invalid = Assertions.assertThrowsExactly(
                IllegalArgumentException.class, () -> rig.app.recordFlow("../add-book-instance"));
            Assertions.assertEquals("not a flow name: ../add-book-instance", invalid.getMessage());
        }
    }
}
