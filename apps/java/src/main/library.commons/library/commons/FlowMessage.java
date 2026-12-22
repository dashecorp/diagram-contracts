package library.commons;

// docs/verification/flow-recordings.md "Reading a flow recording": kind is call for a call and event
// for a delivery, and only these factories choose it.
public record FlowMessage(
        String sender,
        String receiver,
        String kind,
        String name,
        String publication) {

    private static final String ACTOR = "actor";
    private static final String CALL = "call";
    private static final String EVENT = "event";

    public static FlowMessage call(String sender, String receiver, String name) {
        return new FlowMessage(sender, receiver, CALL, name, null);
    }

    public static FlowMessage callFromActor(String receiver, String name) {
        return call(ACTOR, receiver, name);
    }

    public static FlowMessage delivery(
            String sender, String receiver, String name, String publication) {
        return new FlowMessage(sender, receiver, EVENT, name, publication);
    }
}
