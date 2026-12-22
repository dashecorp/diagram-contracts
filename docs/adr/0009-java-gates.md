---
title: "ADR 0009: The Java app's layout and gates"
kind: decision
status: current
owner: lead
describes: [apps/java/javac-sources.txt, apps/java/src/main/library.commons/module-info.java, apps/java/src/main/library.catalogue/module-info.java, apps/java/src/main/library.lending/module-info.java, apps/java/src/main/library.main/module-info.java, tools/verify/config/java-build.json, tools/verify/engine/java-build.ts, tools/verify/java-build-files.ts, tools/verify/java/FactReader.java, tools/verify/engine/java-extraction.ts, tools/verify/java-extract.ts, tools/verify/engine/java-classes.ts, tools/verify/java-classes.ts, tools/verify/config/java-classes.json, tools/verify/config/java-layers.json, apps/java/src/test/library/SkeletonTest.java, tools/verify/engine/java-tests.ts, tools/verify/java-tests.ts]
enforced_by: [JAVA-tree, JAVA-pin, JAVA-test-tree, JAVA-module, JAVA-files, JAVA-reader, JAVA-module-edge, JAVA-javap, JAVA-member, JAVA-type, JAVA-layer-jdk, JAVA-class-root, JAVA-class-name, JAVA-test-api, JAVA-test-run, JAVA-sqlite]
decided: accepted (lead, Claude, 2026-12-18, D96, within the owner's plan D90; design #356 approved by the fourth fresh Opus review, 2026-12-15)
date: 2026-12-18
---

# ADR 0009: The Java app's layout and gates

Current for the parts that are built (D101): the layout, the lead-owned files, the pre-JDK gates (#370, in `all.ts`
and the required `check` job), the reader's module, import and type facts with the module edges (#372), the class
checks with the thread, file, HttpServer and driver rules (#374, #376), and the JUnit test runs with the lead's pinned
smoke test, the JUnit API allow-list and the SQLite constant check (#379), in CI's `jdk` job, a required check since
dashecorp/infra#1088 (applied 2026-12-21, D120). Later slices of #353, not built yet: the reader's event, handler and SQL facts with G3 and G4 shapes
and "SQL only through the owning module's capability"; the Java SQL-surface gates of the JUnit and sqlite-jdbc review's
condition 7.2.6 (no ATTACH, VACUUM INTO, backup, restore, PRAGMA beyond an allow-list, FTS, R-Tree or extension
functions), with a JDBC URL or SQL built from fragments; component and layer edges between app classes; tests read only; parity by scenario id with the
CS twins; the worker-input filter, model ids and the VM's `repo-tool` and pins.
The design with its four reviews is #356; the experiment is #353 and D90.

## Context

D90 reopens the Java port as an experiment: the worker builds the pilot slice in Java from the diagrams, the scenarios
and tests written first, and never sees the Node or C# code. The gates must give Java the same results as Node and C#
(modules, lending components, layers, events and tables against the same diagrams, flows compared by G5), and the
worker must not be able to change what checks it. Four fresh Opus reviews of the design asked for changes three times;
each was adopted, then the fourth approved.

## Decision

**Layout.** `apps/java` holds one JPMS module per diagram module: `library.commons`, `library.catalogue`,
`library.lending`, `library.main`. Their `requires` lines are the modules diagram's edges, so `javac` refuses an edge
the diagram lacks (as the project references do in ADR 0008); besides them, a module may require only the JDK and
library modules pinned for it in `tools/verify/config/java-build.json` (`java.sql`, `jdk.httpserver`,
`org.xerial.sqlitejdbc`, D32). Lending's components are packages, each with its face in
its root package; layers are sub-packages (`domain`, `application`, `infrastructure`, `web`). A layer may name the
types of its own root package except the entry point and the face class: the face's values, records and enums, its
rejection types and the ports it declares. In that root the entry point wires the layers
and is the only class that names `infrastructure`; in a lending component no other class of the root names a layer,
and in the catalogue the face class holds its use cases, so it names `application` too. The layer edges of the
[layers page](../architecture/layers.md) hold between the sub-packages. A component names another component only
by its root package, and the module's root names only its components' root packages (checked by reading until the
Java edge gates exist). `module-info.java` is
allow-listed: no `requires transitive` or `static`, no `opens`; an export names the module's own package and, when it
is qualified, only modules with an edge to the exporting module. The module files use qualified exports only: with
`-Xlint:all -Werror` and no `requires transitive`, `javac`'s `exports` lint fails the build as soon as a public
signature in a plainly exported package names another module's type, and a qualified export is not checked that way
(#405, tried with the pinned JDK). Plain `javac`, `jar` and the JUnit console, no build tool (D24).

**No javac plugins.** The reader and every `javac` run (main and test compiles included) get `-proc:none`, an
explicit empty `-classpath` and `--processor-path` outside the checkout, and a working directory outside the tree. A
negative control plants a plugin that would write a marker file and shows nothing runs. The toolchain review's compile
command gets the same change, as an addendum.

**Reader.** A small Java program on the compiler tree API (D24) parses only and prints facts as escaped, size-limited
JSON: package, imports, type declarations, events constructed and published, handler registrations, SQL literals at
capability calls. A TypeScript adapter (`tools/verify/engine/java-*.ts`) turns them into the neutral model the comparer already uses. The reader reads
exactly the committed javac file list (every `.java` file under each module root; the gate regenerates it and compares)
and fails on a parse error, an unknown form, a fully qualified name, an on-demand or static import, or a module
with no file. A designed edge that is not built fails. The adapter fails on a non-zero exit, a timeout or a schema
mismatch.

**What the lead owns** (pinned by SHA-256, protected under ADR 0005):

- the build files: each `module-info.java`, the fixed `javac` and `java` command lines, the javac file list, a
  `.gitignore` if any (D31), and the Java test count in `tools/verify/expected-tests.json` (D29);
- the whole test tree: the Java root's `src/test` holds exactly the pinned files (the smoke test, and the lead's tests of each part from the pull request that builds it: the commons tests since #399, the dispatcher tests since #402, the store tests since #406, the catalogue tests since #408, the store tests of lending's database since #410, the lending tests since #412, the tests of the hold route and of main since #414). Every Java test is lead-written, so D29's
  flow for worker-added tests does not apply.

**Gates before any JDK command** (each with a broken fixture and a negative control):

- *Tree:* an allow-list, the twin of `NET-tree`: listed directories, plain file names, the extensions `.java` and
  `.md` plus the pinned build files by name, the D31 dotfile rule; no link, non-regular file, resource, `META-INF`,
  class file or jar.
- *Pins:* every pinned file present and matching; an edited, added or deleted test file fails. The Java pins join the
  worker VM's pin list.

**Gates on compiled classes, before any test** (every refused name below has its own negative control):

- *Names:* a constant-pool (`javap`) check on main and test classes. It allow-lists JDK types per layer at the bytecode
  level, implicit `java.lang` included (the twin of `CS-builtin`), with a bootstrap allow-list for what the compiler
  itself emits (such as `LambdaMetafactory` and `StringConcatFactory`), and refuses by name at least: `System.exit`,
  `Runtime.exit`, `Runtime.halt`, `System.getenv`, `System.getProperties`, `System.setProperties`,
  `System.setProperty`, `System.clearProperty`, `System.setOut`, `System.setErr`, `Runtime.addShutdownHook`;
  reflection and `java.lang.invoke` (`Class.forName`, `getMethod`, `getField`, `getConstructor`,
  `getDeclaredConstructor`, `getDeclaredMethod`, `getDeclaredField`, `Field.set*`, `setAccessible`, `newInstance`,
  `invoke`, `invokeExact`, and `java.lang.invoke` beyond the bootstrap list), `ServiceLoader`; `parallel`, `parallelStream`, `Arrays.parallel*`;
  `finalize`; class loaders and `defineClass`, `ProcessBuilder`, `Runtime.exec`, `System.load*`, `java.lang.foreign`,
  `sun.misc` (the toolchain review's §2.5.4 list). It also checks the module, component and layer edges against the
  same model.
- *Classes:* no type name in both `out/main` and `out/test`, and no main class outside the app's own package roots.
- *SQL, files, events:* SQL only through the owning module's capability, the driver only in commons (as
  `CS-sql-placement`); files only in the composition root's flow-log writer (D50), tests read only; events and SQL in
  shapes the extractor can read, so indirection cannot hide an edge (G3, G4). For SQL that shape is one plain string
  literal for each statement, with the table's name written in it: at a call of the capability, or in a module's
  database factory for its schema and for the statements of its stores. No statement is built from parts, and commons
  holds no statement that names a table: a store gets its statements from the factory of the module that owns the
  table (#405). Only a module's database factory (`CatalogueDatabase`, `LendingDatabase`) opens the commons database
  and asks it for a store or a capability; a component gets its capability from its module's entry point and never
  holds the database. Lending's factory hands out one capability for each component that owns tables, with exactly
  that component's tables of the [data page](../architecture/data.md), and none for the module's own outbox,
  receipts and dead letters (#409). Until the Java data gate exists, this paragraph is checked by reading.
- *Threads:* none in app code: no parallel streams, async `CompletableFuture`, `Timer`, shutdown hooks, `Cleaner` or
  `finalize`. One grant, as in `tools/verify/config/dotnet-build.json`: the composition root may name
  the exact `HttpServer` types for the HTTP host's listener. `Thread`, `Executors` and `setExecutor` are refused
  everywhere.

**Flow recordings (G5).** The Java app records a flow as the Node app does ([flow recordings](../verification/flow-recordings.md)).
Main holds the app's one `FlowRecorder` and hands it to both modules and to the dispatcher; it records nothing until
`recordFlow` names a flow. A record is made where the message happens:

| Message | Recorded by | When |
|---|---|---|
| A command from outside: `AddBook`, `AddBookInstance` (receiver `catalogue`), `CreatePatron`, `PlaceOnHold` (receiver `patron`), sender `actor` | the module's face | as the command arrives, before its transaction, so a rejected command is in the log |
| `POST /profiles/{patronId}/holds`, `actor` to `patronprofile` | the route | as the request reaches it, before the patron id or the body is checked, so a malformed request is in the log |
| `PlaceOnHold`, `patronprofile` to `patron` | lending's root, where it gives the route its way to place a hold | each time the route calls the command, before its transaction |
| `FindAvailableBook`, `patron` to `book` | lending's root, where it gives the patron the book's answer | each time the hold command asks; the same query through the face is not recorded |
| `CancelDuplicateHold`, `patron` to `patron` | the patron's handler of `BookDuplicateHoldFound` | as the handler starts, also when it then finds nothing to cancel |
| A delivery (kind `event`): the publishing component to the handler's component, the event's type, the event's id as publication | the dispatcher | inside the handler's transaction, after the receipt check and before the handler runs |

`library.main.FlowLog` is the one class that names a file type (D50; its grant in `java-layers.json` holds
`FileAttribute` since #414, because creating a directory names it). It writes `java/<flow>.jsonl` below the directory main
was given, one JSON object per line with the keys of the recordings page in its order, and reads a log back for the
test seam. The lead's tests record the three pilot flows into `/tmp/library-flow-logs` and use directories below it
for logs of their own, because the worker VM's test run may write nowhere else.

CI compares the recordings with the diagrams in the `jdk` job, as the other jobs do for their apps (D45, D104,
D128). In the test run `/tmp/library-flow-logs` is the namespace's own noexec tmpfs, written as `nobody`. Before the
namespace ends, root copies out only the pilot flows the diagrams name (read from the checkout before any test
runs), each read as `nobody` (so a link reaches nothing `nobody` could not read), a regular file and no link, with a
time limit and at most 1 MiB, into a new root-owned directory under `$RUNNER_TEMP`; a missing, linked, non-regular
or larger log fails the run, and a log of a test's own, below the shared directory, is never copied. A last `jdk`
step, after every JUnit run, checks the checkout is unchanged and runs `tools/verify/flows.ts --app java=full` on
that directory with workflow commands stopped. The logs are untrusted: the comparer reads at most 1 MiB per log
without following a link, and refuses a control character in a value.

**Test runs.** The class path puts main before test (`out/main:out/test`). `--illegal-native-access=deny`, with native
access and `--add-modules` for `org.xerial.sqlitejdbc` only (D32's JNDI and rowset refusals kept), and
`--finalization=disabled`. JUnit runs as `nobody` with no network, under every condition of D24 and D27 (exact count,
nothing aborted or skipped, no `@Disabled` or assumptions; no `org.sqlite` properties from code, the fixed URL). The
class-path order and the module rename are an addendum to [the JUnit and sqlite-jdbc review](../security/junit-sqlite-jdbc-review.md)
§6, not a silent edit. Built (#379): the tests are compiled on the class path against the main output's module
directories, run by the review's fixed console command in new network and mount namespaces, and judged from the
console's summary (`JAVA-test-run`); a test may name only JUnit's `Test`, `Assertions` (not
`assertTimeoutPreemptively`), `DisplayName` and function types (`JAVA-test-api`); and no constant in a main or test
class names extension loading, a `:resource:` URL or `org.sqlite`, or a JDBC URL other than `jdbc:sqlite::memory:` and
`jdbc:sqlite:` with one path value at run time (`JAVA-sqlite`, the review's 7.2.4 and 7.2.5 as far as constants show
them). The fixed URL against fragments and the SQL surface (7.2.6) come with the SQL gates.

**Parity and fairness.** Scenario tests (citing S1 to S26) are matched by scenario id across the three apps; tests of
app-internal behaviour are exempt for Java. Every `CS-*` rule gets a Java twin or a reasoned "n/a". The worker's inputs
are filtered of Node and C# file and type names, and each request records the model id.

**Where it runs.** Every JDK command runs only in CI and the worker VM (D24), never on the Mac; the VM's `repo-tool`
runs the same commands. No Java language server runs on the worker's tree on the Mac. The CI job changes `.github/workflows/`, so its pull request stays a draft until the owner says
yes; `jdk` is a required check (branch protection, changed only through OpenTofu: dashecorp/infra#1088, D120).

**Order.** This record; the skeleton with the tree, pin and test-tree gates; module and layer extraction; the class
checks; the CI job (owner's yes); then the tests first and the worker jobs (#353 steps 3 and 4). The original
`ddd-by-examples/library` is read after the Java app's own gates (design order), fetched by pinned commit outside the
checkout, parsed only (`.java` files), with a time limit.

## Consequences

- Java costs more gate code than C# did: the reader and the class checks are new. The JDK parses Java, so the
  extraction should be smaller than the Node or C# side.
- The worker gets less freedom than in C#: it writes only `apps/java/src/main` and is given every test.
- G5's evidence for Java is worker-written code, as it is for C#.
