package library.lending.dailysheet;

// docs/architecture/faces.md "lending": the statuses of a sheet checkout row.
public enum CheckoutStatus {
    CHECKED_OUT,
    RETURNED,
    OVERDUE
}
