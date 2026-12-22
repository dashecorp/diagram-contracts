package library.lending.dailysheet.domain;

import java.util.List;

// docs/architecture/data.md "Daily sheet rows": a row's status changes in one direction only;
// this names the statuses the row must have now and the status it has after the change.
public record StatusTransition<S>(List<S> required, S after) {

    public StatusTransition {
        required = List.copyOf(required);
    }
}
