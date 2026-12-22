package library.tests.lending;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import library.commons.DomainEvent;
import library.commons.Events;
import library.commons.Publisher;
import library.commons.PublisherError;
import library.commons.RegisteredHandler;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

// What lending registers on and publishes to the bus (docs/architecture/events.md, G3): thirteen handlers whose ids are
// the receipt keys the dispatcher stores (events.md#handlers-and-their-ids), and publishers that may publish only the
// events the manifest lists (docs/runtime.md#rules-the-tests-pin-down).
final class LendingWiringTest {

    // The handlers by event type, from docs/architecture/events.md#handlers-and-their-ids.
    private static final Map<String, List<String>> HANDLER_IDS = Map.of(
        "BookInstanceAddedToCatalogue", List.of("book.on-instance-added"),
        "BookPlacedOnHold", List.of("book.on-placed-on-hold", "dailysheet.on-placed-on-hold"),
        "BookHoldCanceled", List.of("book.on-hold-canceled", "dailysheet.on-hold-canceled"),
        "BookCheckedOut", List.of("book.on-checked-out", "dailysheet.on-checked-out"),
        "BookReturned", List.of("book.on-returned", "dailysheet.on-returned"),
        "BookHoldExpired", List.of("book.on-hold-expired", "dailysheet.on-hold-expired"),
        "OverdueCheckoutRegistered", List.of("dailysheet.on-overdue-registered"),
        "BookDuplicateHoldFound", List.of("patron.on-duplicate-hold-found"));

    // Doc: docs/architecture/faces.md#lending ("its handler ids are the thirteen") and events.md#handlers-and-their-ids
    // ("the registered handlers must equal the arrows in the diagram, and the bus refuses to start otherwise"): the bus
    // seals with exactly thirteen lending handlers registered (the rig seals the bus after creating lending).
    @Test
    @DisplayName("G3: seal passes with the thirteen lending handlers registered")
    void g3SealPassesWithTheThirteenLendingHandlersRegistered() {
        try (LendingRig rig = LendingRig.open()) {
            Assertions.assertTrue(rig.bus.isSealed());
            int registered = 0;
            for (String type : HANDLER_IDS.keySet()) {
                registered += rig.bus.handlersFor(type).size();
            }
            Assertions.assertEquals(13, registered);
        }
    }

    // Doc: docs/architecture/events.md#handlers-and-their-ids (the table of handler ids; a handler's id is
    // `<component>.on-<event>`, belongs to the module `lending`, and is its receipt key): each event type has exactly
    // those handlers, registered by their component.
    @Test
    @DisplayName("G3: the handler ids are the receipt keys, registered by their component")
    void g3TheHandlerIdsAreTheReceiptKeysRegisteredByTheirComponent() {
        try (LendingRig rig = LendingRig.open()) {
            for (Map.Entry<String, List<String>> expected : HANDLER_IDS.entrySet()) {
                List<String> ids = new ArrayList<>();
                for (RegisteredHandler handler : rig.bus.handlersFor(expected.getKey())) {
                    ids.add(handler.handlerId());
                    Assertions.assertEquals("lending", handler.module(), handler.handlerId());
                    Assertions.assertTrue(handler.handlerId().startsWith(handler.component() + "."), handler.handlerId());
                    Assertions.assertEquals(expected.getKey(), handler.type(), handler.handlerId());
                }
                Collections.sort(ids);
                Assertions.assertEquals(expected.getValue(), ids, expected.getKey());
            }
        }
    }

    // Doc: docs/architecture/events.md (the diagram: only `book --> BookDuplicateHoldFound` and
    // `patron --> BookPlacedOnHold`) and docs/runtime.md#rules-the-tests-pin-down (publisher identity: `publish` throws
    // PublisherError unless the manifest lists the type under that component): the patron component may not publish
    // BookDuplicateHoldFound and the book component may not publish BookPlacedOnHold; nothing is appended.
    @Test
    @DisplayName("G3: the bus refuses an event the manifest does not list for the patron and for the book component")
    void g3TheBusRefusesAnEventTheManifestDoesNotListForThePatronAndForTheBookComponent() {
        try (LendingRig rig = LendingRig.open()) {
            Publisher patron = rig.bus.publisherFor("lending", "patron");
            Publisher book = rig.bus.publisherFor("lending", "book");
            DomainEvent duplicate = Events.newEvent(
                "BookDuplicateHoldFound", "book-1", Map.of(), "event-1", 0L, "correlation-1", null);
            DomainEvent placed =
                Events.newEvent("BookPlacedOnHold", "patron-1", Map.of(), "event-2", 0L, "correlation-2", null);

            Assertions.assertThrows(PublisherError.class, () -> patron.publish(duplicate));
            Assertions.assertThrows(PublisherError.class, () -> book.publish(placed));

            Assertions.assertTrue(rig.log.isEmpty());
        }
    }
}
