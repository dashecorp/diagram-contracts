package library;

import java.io.IOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import org.junit.jupiter.api.Assertions;
import org.junit.jupiter.api.Test;

// ADR 0009, "Test runs", negative control: JUnit runs with no network. This test connects over the loopback
// interface; it passes only where a network exists (CI's positive control brings lo up) and fails in the real run's
// namespace, where no interface is up.
class NetworkTest {
    @Test
    void connectsOverLoopback() throws IOException {
        try (ServerSocket server = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            try (Socket client = new Socket(InetAddress.getLoopbackAddress(), server.getLocalPort())) {
                Assertions.assertTrue(client.isConnected());
            }
        }
    }
}
