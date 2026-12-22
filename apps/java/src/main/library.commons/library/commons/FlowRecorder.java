package library.commons;

// docs/adr/0009-java-gates.md "Flow recordings (G5)": a module created without a recorder records nothing.
public interface FlowRecorder {

    void record(FlowMessage message);

    static FlowRecorder none() {
        return message -> { };
    }
}
