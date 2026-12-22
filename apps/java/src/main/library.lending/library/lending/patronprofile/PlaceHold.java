package library.lending.patronprofile;

import library.commons.Result;
import library.lending.patron.BookPlacedOnHold;
import library.lending.patron.PlaceOnHoldInput;
import library.lending.patron.PlaceOnHoldRejection;

// docs/architecture/faces.md "lending" and docs/architecture/flows/place-on-hold.md "The HTTP route":
// the route places the hold through this port, which lending implements inside one module transaction.
public interface PlaceHold {

    Result<BookPlacedOnHold, PlaceOnHoldRejection> placeOnHold(PlaceOnHoldInput input);
}
