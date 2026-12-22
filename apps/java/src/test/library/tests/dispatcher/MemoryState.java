package library.tests.dispatcher;

// Lead-owned test double support: a store whose whole state can be saved and put back, so MemoryTransaction can roll
// the doubles back when the work throws.
interface MemoryState {

    // A copy of the state that later changes to the store do not touch.
    Object snapshot();

    // Puts back a state taken by snapshot().
    void restore(Object state);
}
