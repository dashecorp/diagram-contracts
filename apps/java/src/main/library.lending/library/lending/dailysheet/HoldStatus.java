package library.lending.dailysheet;

// docs/architecture/faces.md "lending": the statuses of a sheet hold row.
public enum HoldStatus {
    ACTIVE,
    CANCELED,
    EXPIRED,
    CHECKED_OUT
}
