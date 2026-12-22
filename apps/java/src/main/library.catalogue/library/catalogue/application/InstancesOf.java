package library.catalogue.application;

import java.util.List;
import library.catalogue.BookInstance;
import library.catalogue.Isbn;
import library.commons.Result;
import library.commons.ValidationError;

// faces.md, catalogue: instancesOf is a test seam; a text that is no ISBN finds nothing.
public final class InstancesOf {

    private final BookInstanceStore instances;

    public InstancesOf(BookInstanceStore instances) {
        this.instances = instances;
    }

    public List<BookInstance> execute(String isbn) {
        Result<Isbn, ValidationError> parsed = Isbn.of(isbn);
        if (!parsed.isOk()) {
            return List.of();
        }
        return instances.findByIsbn(parsed.value());
    }
}
