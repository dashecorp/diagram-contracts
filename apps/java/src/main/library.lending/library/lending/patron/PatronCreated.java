package library.lending.patron;

// faces.md, lending: CreatePatron gives the new patron's id; faces.md, Java names: PatronCreated(patronId, patronType).
public record PatronCreated(PatronId patronId, PatronType patronType) {
}
