package library.commons;

// docs/runtime.md "Concurrency: two different tests": what a store throws for a save from an old version.
// faces.md commons: a stale aggregate names the kind of aggregate and its id.
public final class AggregateRootIsStale extends RuntimeException {

    private static final long serialVersionUID = 1L;

    private final String aggregateType;
    private final String aggregateId;

    public AggregateRootIsStale(String aggregateType, String aggregateId) {
        super("stale aggregate " + aggregateType + ": " + aggregateId);
        this.aggregateType = aggregateType;
        this.aggregateId = aggregateId;
    }

    public String aggregateType() {
        return aggregateType;
    }

    public String aggregateId() {
        return aggregateId;
    }
}
