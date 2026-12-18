---
title: "ADR 0009: The Java app's layout and gates"
kind: decision
status: draft
owner: lead
decided: accepted (owner, 2026-12-15, D90: "Approve as recommended (Recommended)"; design #356 approved by the fourth fresh Opus review, 2026-12-15)
date: 2026-12-18
---

# ADR 0009: The Java app's layout and gates

Draft until its gates exist: it turns current, with their rule ids in `enforced_by`, in the pull request that adds
them. The design with its four reviews is #356; the experiment is #353 and D90.

## Context

D90 reopens the Java port as an experiment: the worker builds the pilot slice in Java from the diagrams, the scenarios
and tests written first, and never sees the Node or C# code. The gates must give Java the same results as Node and C#
(modules, lending components, layers, events and tables against the same diagrams, flows compared by G5), and the
worker must not be able to change what checks it. Four fresh Opus reviews of the design asked for changes three times;
each was adopted, then the fourth approved.

## Decision

**Layout.** `apps/java` holds one JPMS module per diagram module: `library.commons`, `library.catalogue`,
`library.lending`, `library.main`. Their `requires` lines are the modules diagram's edges, so `javac` refuses an edge
the diagram lacks (as the project references do in ADR 0008). Lending's components are packages, each with its face in
its root package; layers are sub-packages (`domain`, `application`, `infrastructure`, `web`). `module-info.java` is
allow-listed: no `requires transitive` or `static`, no `opens`, qualified exports for the database factories. Plain
`javac`, `jar` and the JUnit console, no build tool (D24).

**Reader.** A small Java program on the compiler tree API (D24) parses only (`-proc:none`, an empty `-classpath` and
`--processor-path` outside the checkout, working directory outside the tree) and prints facts as escaped,
size-limited JSON. A TypeScript adapter turns them into the neutral model the comparer already uses. The reader reads
exactly the committed javac file list (every `.java` file under each module root; the gate regenerates it and compares)
and fails on a parse error, an unknown form, a fully qualified outside name, an on-demand or static import, or a module
with no file. A designed edge that is not built fails. The adapter fails on a non-zero exit, a timeout or a schema
mismatch.

**What the lead owns** (pinned by SHA-256, protected under ADR 0005):

- the build files: each `module-info.java`, the fixed `javac` and `java` command lines, the javac file list, a
  `.gitignore` if any (D31), and the Java test count in `tools/verify/expected-tests.json` (D29);
- the whole test tree: `apps/java/src/test` holds exactly the pinned files. Every Java test is lead-written, so D29's
  flow for worker-added tests does not apply.

**Gates before any JDK command** (each with a broken fixture and a negative control):

- *Tree:* an allow-list, the twin of `NET-tree`: listed directories, plain file names, the named extensions; no link,
  non-regular file, resource, `META-INF`, class file or jar.
- *Pins:* every pinned file present and matching; an edited, added or deleted test file fails.

**Gates on compiled classes, before any test:**

- *Names:* a constant-pool (`javap`) check on main and test classes. It allow-lists JDK types per layer at the bytecode
  level, implicit `java.lang` included (the twin of `CS-builtin`), and refuses by name at least: `System.exit`,
  `Runtime.exit`, `Runtime.halt`, `System.getenv`, `System.getProperties`, `System.setProperties`,
  `System.setProperty`, `System.clearProperty`, `System.setOut`, `System.setErr`, `Runtime.addShutdownHook`;
  reflection and `java.lang.invoke` (`Class.forName`, `getMethod`, `getField`, `getConstructor`,
  `getDeclaredConstructor`, `getDeclaredMethod`, `getDeclaredField`, `Field.set*`, `setAccessible`, `newInstance`,
  `invoke`, `invokeExact`, `MethodHandles`), `ServiceLoader`; `parallel`, `parallelStream`, `Arrays.parallel*`;
  `finalize`; class loaders and `defineClass`, `ProcessBuilder`, `Runtime.exec`, `System.load*`, `java.lang.foreign`,
  `sun.misc` (the toolchain review's §2.5.4 list). It also checks the module, component and layer edges against the
  same model.
- *Classes:* no type name in both `out/main` and `out/test`, and no main class outside the app's own package roots.
- *SQL, files, events:* SQL only through the owning module's capability, the driver only in commons (as
  `CS-sql-placement`); files only in the composition root's flow-log writer (D50), tests read only; events and SQL in
  shapes the extractor can read, so indirection cannot hide an edge (G3, G4).
- *Threads:* none in app code. One grant, as in `tools/verify/config/dotnet-build.json`: the composition root may name
  the exact `HttpServer` types for the HTTP host's listener. `Thread`, `Executors` and `setExecutor` are refused
  everywhere.

**Test runs.** The class path puts main before test (`out/main:out/test`). `--illegal-native-access=deny`, with native
access and `--add-modules` for `org.xerial.sqlitejdbc` only (D32's JNDI and rowset refusals kept), and
`--finalization=disabled`. JUnit runs as `nobody` with no network, under every condition of D24 and D27 (exact count,
nothing aborted or skipped, no `@Disabled` or assumptions; no `org.sqlite` properties from code, the fixed URL). The
class-path order and the module rename are an addendum to [the JUnit and sqlite-jdbc review](../security/junit-sqlite-jdbc-review.md)
§6, not a silent edit.

**Parity.** Scenario tests (citing S1 to S26) are matched by scenario id across the three apps; tests of app-internal
behaviour are exempt for Java. Every `CS-*` rule gets a Java twin or a reasoned "n/a".

**Where it runs.** Every JDK command runs only in CI and the worker VM (D24), never on the Mac; the VM's `repo-tool`
runs the same commands. The CI job changes `.github/workflows/`, so its pull request stays a draft until the owner says
yes; `java` becomes a required check through dashecorp/infra before the worker jobs.

**Order.** This record; the skeleton with the tree, pin and test-tree gates; module and layer extraction; the class
checks; the CI job (owner's yes); then the tests first and the worker jobs (#353 steps 3 and 4). The original
`ddd-by-examples/library` is read last, fetched by pinned commit outside the checkout, parsed only, with a time limit.

## Consequences

- Java costs more gate code than C# did: the reader and the class checks are new. The JDK parses Java, so the
  extraction should be smaller than the Node or C# side.
- The worker gets less freedom than in C#: it writes only `apps/java/src/main` and is given every test.
- G5's evidence for Java is worker-written code, as it is for C#.
