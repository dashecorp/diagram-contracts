import com.sun.net.httpserver.HttpServer;
import java.lang.ref.Cleaner;
import java.util.Timer;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;
import java.util.concurrent.ForkJoinPool;

public final class Threads {
    private Threads() {
    }

    static void work() {
    }

    static void run(HttpServer server) {
        new Thread(Threads::work).start();
        Executors.newSingleThreadExecutor();
        CompletableFuture.runAsync(Threads::work);
        new Timer();
        Cleaner.create();
        ForkJoinPool.commonPool();
        Runtime.getRuntime().addShutdownHook(new Thread(Threads::work));
        server.setExecutor(null);
    }
}
