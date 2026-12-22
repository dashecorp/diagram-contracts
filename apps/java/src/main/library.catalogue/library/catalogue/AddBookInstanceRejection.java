package library.catalogue;

// faces.md, catalogue: AddBookInstance's rejection is invalid input or an unknown ISBN.
public sealed interface AddBookInstanceRejection
        permits RejectedInput, UnknownIsbn {
}
