package library.main;

import library.commons.FlowMessage;
import library.commons.FlowRecorder;
import library.commons.JsonText;

// docs/verification/flow-recordings.md "Reading a flow recording": the app's one recorder forwards
// each message to the current flow and numbers its lines from 1.
final class FlowLogRecorder implements FlowRecorder {

    private final FlowLog flowLog;
    private String flow;
    private int seq;

    FlowLogRecorder(FlowLog flowLog) {
        this.flowLog = flowLog;
    }

    void startFlow(String flow) {
        this.flow = flow;
        this.seq = 0;
    }

    void stop() {
        this.flow = null;
    }

    @Override
    public void record(FlowMessage message) {
        if (flow == null) {
            return;
        }
        seq++;
        StringBuilder line = new StringBuilder();
        line.append("{\"flow\":");
        line.append(JsonText.quote(flow));
        line.append(",\"seq\":");
        line.append(seq);
        line.append(",\"sender\":");
        line.append(JsonText.quote(message.sender()));
        line.append(",\"receiver\":");
        line.append(JsonText.quote(message.receiver()));
        line.append(",\"kind\":");
        line.append(JsonText.quote(message.kind()));
        line.append(",\"name\":");
        line.append(JsonText.quote(message.name()));
        line.append(",\"publication\":");
        if (message.publication() == null) {
            line.append("null");
        } else {
            line.append(JsonText.quote(message.publication()));
        }
        line.append('}');
        flowLog.append(flow, line.toString());
    }
}
