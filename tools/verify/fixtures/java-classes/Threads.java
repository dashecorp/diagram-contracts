import com.sun.net.httpserver.HttpServer;
import java.lang.ref.Cleaner;
import java.util.List;
import java.util.Timer;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountedCompleter;
import java.util.concurrent.Executors;
import java.util.concurrent.ForkJoinPool;
import java.util.concurrent.ForkJoinTask;
import java.util.concurrent.RecursiveAction;
import java.util.concurrent.RecursiveTask;
import java.util.concurrent.SubmissionPublisher;
import java.util.concurrent.TimeUnit;
import java.util.stream.StreamSupport;

public final class Threads {
    private Threads() {
    }

    static final class Mine extends CompletableFuture<String> {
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

    static void pools(CompletionStage<String> stage, ForkJoinTask<?> task, RecursiveTask<String> recursive,
            RecursiveAction action, CountedCompleter<?> completer) {
        stage.thenRunAsync(Threads::work);
        Mine.supplyAsync(() -> "a");
        CompletableFuture.delayedExecutor(1, TimeUnit.SECONDS);
        new CompletableFuture<String>().orTimeout(1, TimeUnit.SECONDS);
        new CompletableFuture<String>().completeOnTimeout("a", 1, TimeUnit.SECONDS);
        new CompletableFuture<String>().defaultExecutor();
        new ConcurrentHashMap<String, String>().forEach(1L, (key, value) -> { });
        StreamSupport.stream(List.of("a").spliterator(), true);
        task.fork();
        recursive.join();
        action.invoke();
        completer.tryComplete();
        new SubmissionPublisher<String>().close();
    }
}
