package library.lending.patronprofile;

// docs/architecture/faces.md "lending" and docs/architecture/flows/place-on-hold.md "The HTTP route":
// the route's answer is a status and the answer's text, empty for 200.
public record HoldHttpAnswer(int status, String body) {
}
