package library.commons;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;

public final class Bus {

    private final Map<String, ModulePorts> modules;
    private final List<RegisteredHandler> handlers = new ArrayList<>();
    private boolean sealed;

    private Bus(Map<String, ModulePorts> modules) {
        this.modules = new LinkedHashMap<>(modules);
    }

    public static Bus create(Map<String, ModulePorts> modules) {
        return new Bus(modules);
    }

    public void subscribe(HandlerRegistration registration, Consumer<DomainEvent> handler) {
        if (sealed) {
            throw new IllegalStateException("bus is sealed");
        }
        handlers.add(new RegisteredHandler(
                registration.handlerId(),
                registration.module(),
                registration.component(),
                registration.type(),
                handler));
    }

    public void seal() {
        if (sealed) {
            throw new IllegalStateException("bus is already sealed");
        }
        List<String> problems = new ArrayList<>();
        checkPorts(problems);
        checkUnknownModules(problems);
        checkDuplicateHandlerIds(problems);
        checkDuplicateRegistrations(problems);
        checkWiring(problems);
        if (!problems.isEmpty()) {
            throw new WiringError(problems);
        }
        sealed = true;
    }

    public boolean isSealed() {
        return sealed;
    }

    public Publisher publisherFor(String module, String component) {
        ModulePorts ports = modules.get(module);
        if (ports == null) {
            throw new IllegalArgumentException("unknown module: " + module);
        }
        PublisherIdentity identity = new PublisherIdentity(module, component);
        return event -> publish(ports, identity, component, event);
    }

    public List<RegisteredHandler> handlersFor(String type) {
        requireSealed();
        List<RegisteredHandler> matching = new ArrayList<>();
        for (RegisteredHandler handler : handlers) {
            if (handler.type().equals(type)) {
                matching.add(handler);
            }
        }
        return List.copyOf(matching);
    }

    public List<String> moduleNames() {
        requireSealed();
        return List.copyOf(modules.keySet());
    }

    public ModulePorts ports(String module) {
        requireSealed();
        ModulePorts ports = modules.get(module);
        if (ports == null) {
            throw new IllegalArgumentException("unknown module: " + module);
        }
        return ports;
    }

    private void publish(
            ModulePorts ports, PublisherIdentity identity, String component, DomainEvent event) {
        Manifest manifest = ports.manifest();
        if (!listsPublish(manifest, component, event.type())) {
            throw new PublisherError(
                    "manifest does not list " + event.type() + " for " + component
                            + " (" + identity.module() + ")");
        }
        Events.validatePayload(event.payload());
        ports.outbox().append(new OutboxEntry(event, identity));
    }

    private static boolean listsPublish(Manifest manifest, String component, String type) {
        if (manifest == null || manifest.publishes() == null) {
            return false;
        }
        List<String> types = manifest.publishes().get(component);
        return types != null && types.contains(type);
    }

    private void checkPorts(List<String> problems) {
        for (String module : modules.keySet()) {
            ModulePorts ports = modules.get(module);
            if (ports == null) {
                problems.add("missing port: manifest (" + module + ")");
                problems.add("missing port: outbox (" + module + ")");
                problems.add("missing port: receipts (" + module + ")");
                problems.add("missing port: transaction (" + module + ")");
                continue;
            }
            if (ports.manifest() == null) {
                problems.add("missing port: manifest (" + module + ")");
            }
            if (ports.outbox() == null) {
                problems.add("missing port: outbox (" + module + ")");
            }
            if (ports.receipts() == null) {
                problems.add("missing port: receipts (" + module + ")");
            }
            if (ports.transaction() == null) {
                problems.add("missing port: transaction (" + module + ")");
            }
        }
    }

    private void checkUnknownModules(List<String> problems) {
        for (RegisteredHandler handler : handlers) {
            if (!modules.containsKey(handler.module())) {
                problems.add(
                        "handler module is not part of the bus: "
                                + handler.handlerId() + " (" + handler.module() + ")");
            }
        }
    }

    private void checkDuplicateHandlerIds(List<String> problems) {
        Map<String, Integer> counts = new LinkedHashMap<>();
        for (RegisteredHandler handler : handlers) {
            counts.put(handler.handlerId(), counts.getOrDefault(handler.handlerId(), 0) + 1);
        }
        for (String handlerId : counts.keySet()) {
            if (counts.get(handlerId) > 1) {
                problems.add("duplicate handler id: " + handlerId);
            }
        }
    }

    private void checkDuplicateRegistrations(List<String> problems) {
        Map<RegistrationKey, Integer> counts = new LinkedHashMap<>();
        for (RegisteredHandler handler : handlers) {
            RegistrationKey key =
                    new RegistrationKey(handler.module(), handler.component(), handler.type());
            counts.put(key, counts.getOrDefault(key, 0) + 1);
        }
        for (RegistrationKey key : counts.keySet()) {
            if (counts.get(key) > 1) {
                problems.add(
                        "duplicate registration: " + key.type() + " -> " + key.component()
                                + " (" + key.module() + ")");
            }
        }
    }

    private void checkWiring(List<String> problems) {
        for (String module : modules.keySet()) {
            ModulePorts ports = modules.get(module);
            if (ports == null || ports.manifest() == null) {
                continue;
            }
            Set<RegistrationKey> expected = new LinkedHashSet<>();
            Map<String, List<String>> handles = ports.manifest().handles();
            if (handles != null) {
                for (String component : handles.keySet()) {
                    List<String> types = handles.get(component);
                    if (types == null) {
                        continue;
                    }
                    for (String type : types) {
                        expected.add(new RegistrationKey(module, component, type));
                    }
                }
            }
            Set<RegistrationKey> registered = new LinkedHashSet<>();
            for (RegisteredHandler handler : handlers) {
                if (handler.module().equals(module)) {
                    registered.add(
                            new RegistrationKey(module, handler.component(), handler.type()));
                }
            }
            for (RegistrationKey key : registered) {
                if (!expected.contains(key)) {
                    problems.add(
                            "handler not listed in manifest: " + key.type() + " -> "
                                    + key.component() + " (" + key.module() + ")");
                }
            }
            for (RegistrationKey key : expected) {
                if (!registered.contains(key)) {
                    problems.add(
                            "missing handler: " + key.type() + " -> " + key.component()
                                    + " (" + key.module() + ")");
                }
            }
        }
    }

    private void requireSealed() {
        if (!sealed) {
            throw new IllegalStateException("bus is not sealed");
        }
    }

    private record RegistrationKey(String module, String component, String type) {
    }
}
