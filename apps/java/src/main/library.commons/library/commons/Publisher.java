package library.commons;

// Faces.md commons: a publisher appends only events its manifest lists.
public interface Publisher {

    void publish(DomainEvent event);
}
