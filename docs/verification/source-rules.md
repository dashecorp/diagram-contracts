---
title: How the gates read source code
kind: reference
status: current
owner: lead
describes: [tools/verify/contracts.ts, tools/verify/imports.ts, tools/verify/source.ts, tools/verify/layout.ts, tools/verify/g1-modules.ts, tools/verify/g2-layers.ts, tools/verify/g3-events.ts, tools/verify/g4-data.ts, tools/verify/engine/node-structure.ts, tools/verify/engine/node-events.ts, tools/verify/engine/manifest-grammar.ts, tools/verify/engine/node-data.ts, tools/verify/engine/sql-statement.ts, tools/verify/engine/containers.ts, tools/verify/engine/publisher-owner.ts, tools/verify/config/library.json, docs/architecture/layers.md]
enforced_by: [DOCS-verified, DOCS-blocks, DOCS-guide, DOCS-exists]
---

# How the gates read source code

The rules the Node source gates G1 to G4 fail on, each named by its rule id, and the code shapes they read. Each
statement ends with the test that asserts it; the table is generated from the rule register and the rule notes, as
[Code standards](../code-standards.md) lists them. A failure's form is in the [Verification](README.md) guide. <!-- verified-by: tools/verify/docs-standard.test.ts > slice 4a: DOCS-verified fails each broken reference fixture; the good current and draft references pass --> <!-- verified-by: tools/verify/source-rules.test.ts > slice 4f: a backticked rule id on a current page must be in the rule register -->

<!-- generated:source-rules -->
| Rule id | Gate | Rule |
|---|---|---|
| `G1-scan` | G1 | The import scanner fails closed: a file it cannot read, a package, require, a non-literal import(), a specifier not spelled plainly, a path that leaves src/ or does not resolve |
| `G1-source-layout` | G1 | Every file under src/ has a place in the source layout |
| `G1-loading` | G1 | No dynamic loading names (process, globalThis, eval, Function, createRequire, ...) and no regex literals; main.ts may read process.env and process.argv only |
| `G1-manifest-import` | G1 | module.ts imports nothing, is never re-exported, and only its module face or main.ts imports it |
| `G1-database-import` | G1 | database.ts is never re-exported, never imported by another module, and imported only by its module face (or as a type by its infrastructure) |
| `G1-module-edge` | G1 | An import between modules is an edge of the modules diagram |
| `G1-past-face` | G1 | An import between modules or lending components targets the other side's index.ts |
| `G1-component-edge` | G1 | An import between lending components, or from one to another module, is an edge of lending-components |
| `G1-cycle` | G1 | No cycle of value imports between files |
| `G1-container` | G1 | The container diagram shows each shipped app and its entry-point file |
| `G2-scan` | G2 | The import scanner's refusal (G1-scan), reported by G2 |
| `G2-builtin` | G2 | Each file uses only the built-ins its place allows: per layer as layers.md says, node:sqlite in database.ts (as import type in infrastructure, never re-exported), node:fs in main.ts only, none elsewhere |
| `G2-own-face` | G2 | A layer does not import its own component's index.ts |
| `G2-layer-edge` | G2 | An import between two layers of one component is an edge of layers |
| `G3-module-missing` | G3 | A module with an index.ts has its module.ts |
| `G3-manifest-shape` | G3 | module.ts is the one manifest literal G3 reads: the accepted shape, no component or event listed twice |
| `G3-manifest-component` | G3 | A manifest names only its own module's components |
| `G3-event-edge` | G3 | The manifests' publishes and handles equal the events diagram, in both directions |
| `G3-publisher-owner` | G3 | A production file may request only its configured publisher, using two literal owner names |
| `G4-scan` | G4 | The import scanner's refusal (G1-scan), reported by G4 |
| `G4-sql-tag` | G4 | SQL is written only with the db.sql tag: no other tag, alias, brackets or type arguments |
| `G4-factory-call` | G4 | .exec and .prepare only in a module's database factory, each with a string literal; an sql template only inside an owner |
| `G4-sql-unreadable` | G4 | SQL the gate cannot analyse fails: ATTACH, PRAGMA, comments, more than one statement, quoted or dynamic identifiers, backslashes, load_extension |
| `G4-table-owner` | G4 | SQL names only its owner's tables from data.md; a CTE does not shadow a table |
<!-- /generated:source-rules -->

## Contract grammar v1

The contract reader runs before any gate: a contract it refuses fails all.ts with no gate run. It has no rule id. <!-- verified-by: tools/verify/all.test.ts > D: broken contracts fail before any gate runs -->

- A contract is a fenced `mermaid` block whose second line is `%% contract: <name>`. A file may hold several
  contracts; names are unique, also across files, except `flow`, which only a sequence diagram takes and which must be
  followed by `%% test: <flow-name>`, the file's base name. <!-- verified-by: tools/verify/contracts.test.ts > B: every broken fixture is rejected at the expected line --> <!-- verified-by: tools/verify/contracts.test.ts > B: a contract name duplicated across files fails on the later file -->
- A Mermaid block marked `%% example`, or with no contract marker, is not a contract. <!-- verified-by: tools/verify/contracts.test.ts > C: example and unmarked mermaid blocks are ignored -->
- Flowcharts take `a --> b` edges, event nodes `Name{{Name}}` and database nodes `id[(label)]`. Sequence diagrams take
  `actor X`, `participant x`, `a->>b: Message` and `a-->>b: Message`; every contract in `docs/architecture` is written
  in these forms. <!-- verified-by: tools/verify/contracts.test.ts > D: docs/architecture has exactly 13 contracts --> <!-- verified-by: tools/verify/contracts.test.ts > B: every broken fixture is rejected at the expected line -->
- Any other line, an event node whose label differs from its id, an undeclared participant, an empty message, a
  malformed marker or a contract on another diagram type fails the reader at its line, and a contract the gates need
  but no page holds fails too. <!-- verified-by: tools/verify/contracts.test.ts > B: every broken fixture is rejected at the expected line --> <!-- verified-by: tools/verify/contracts.test.ts > D: requireContract throws for a missing name -->

## Source layout (what G1 and G2 read)

`G1-source-layout`: a file's place in an app's `src/` decides its module, component and layer, and the gates read
nothing else. The paths below are relative to `apps/node/`. <!-- verified-by: tools/verify/g1-modules.test.ts > A: locate follows the source layout table -->

| Path | Module | Component | Layer |
|---|---|---|---|
| `src/main.ts` | `main` | — | — | <!-- verified-by: tools/verify/g1-modules.test.ts > A: locate follows the source layout table -->
| `src/commons/index.ts` | `commons` | — | — (public face) | <!-- verified-by: tools/verify/g1-modules.test.ts > A: locate follows the source layout table -->
| `src/commons/**` | `commons` | — | — | <!-- verified-by: tools/verify/g1-modules.test.ts > A: locate follows the source layout table -->
| `src/catalogue/index.ts` | `catalogue` | `catalogue` | — (public face) | <!-- verified-by: tools/verify/g1-modules.test.ts > A: locate follows the source layout table -->
| `src/catalogue/<layer>/**` | `catalogue` | `catalogue` | `<layer>` | <!-- verified-by: tools/verify/g1-modules.test.ts > A: locate follows the source layout table -->
| `src/catalogue/database.ts` | `catalogue` | — | — (database factory) | <!-- verified-by: tools/verify/g1-modules.test.ts > A: locate follows the source layout table -->
| `src/catalogue/module.ts` | `catalogue` | — | — (event manifest) | <!-- verified-by: tools/verify/g1-modules.test.ts > A: locate follows the source layout table -->
| `src/lending/index.ts` | `lending` | `root` | — | <!-- verified-by: tools/verify/g1-modules.test.ts > A: locate follows the source layout table -->
| `src/lending/database.ts` | `lending` | — | — (database factory) | <!-- verified-by: tools/verify/g1-modules.test.ts > A: locate follows the source layout table -->
| `src/lending/module.ts` | `lending` | — | — (event manifest) | <!-- verified-by: tools/verify/g1-modules.test.ts > A: locate follows the source layout table -->
| `src/lending/<component>/index.ts` | `lending` | `<component>` | — (public face) | <!-- verified-by: tools/verify/g1-modules.test.ts > A: locate follows the source layout table -->
| `src/lending/<component>/<layer>/**` | `lending` | `<component>` | `<layer>` | <!-- verified-by: tools/verify/g1-modules.test.ts > A: locate follows the source layout table -->

`<component>` is `patron`, `book`, `dailysheet` or `patronprofile`; `<layer>` is `domain`, `application`,
`infrastructure` or `web`, and no other. <!-- verified-by: tools/verify/config.test.ts > V-7: each configured Node path matches the role and owner reported by the shipped gate -->

Any other file under `src/`, a non-`.ts` file, a symlink or a directory named `*.ts` included, fails `G1-source-layout`
("file outside the source layout"). <!-- verified-by: tools/verify/g1-modules.test.ts > C: each broken fixture reports exactly one violation --> <!-- verified-by: tools/verify/g1-modules.test.ts > F: main.ts may read process.env and process.argv, nothing else of process, and a directory named *.ts is outside the layout --> <!-- verified-by: tools/verify/g1-modules.test.ts > E: a symlink under src is outside the source layout -->

### What the scanner reads

`G1-scan` (reported again as `G2-scan` and `G4-scan`): every gate reads each file with TypeScript's own parser
(`tools/verify/source.ts`, the one module that loads it), and any parse diagnostic fails the file at its line ("cannot
analyse file"), so a recovered parse is never read. <!-- verified-by: tools/verify/source.test.ts > V-6: a syntax error fails closed at its line --> <!-- verified-by: tools/verify/source.test.ts > V-6: exactly one module loads typescript, by its explicit path (addendum 6.12) --> <!-- verified-by: tools/verify/imports.test.ts > A: malformed input fails -->

Before the parser runs, a file must be printable ASCII with LF line ends: a lone CR, U+2028 or a non-ASCII character
fails it ("character not allowed"), and so does a backslash in code ("backslash outside a string"). <!-- verified-by: tools/verify/source.test.ts > V-6: the text check still comes first: a non-ASCII character fails before the parser runs --> <!-- verified-by: tools/verify/imports.test.ts > A: characters a "//" comment ends on, and non-ASCII, cannot be analysed --> <!-- verified-by: tools/verify/imports.test.ts > A: a backslash in code (a unicode escape in a name) cannot be analysed -->

The scanner reads `import ... from '<spec>'`, `import '<spec>'`, `import type ... from '<spec>'`,
`export ... from '<spec>'` (a re-export counts as an import) and `import('<literal>')`, also after a spread. <!-- verified-by: tools/verify/imports.test.ts > A: side-effect and dynamic imports --> <!-- verified-by: tools/verify/imports.test.ts > A: static imports and type-only detection --> <!-- verified-by: tools/verify/imports.test.ts > A: re-exports, and other exports are ignored --> <!-- verified-by: tools/verify/source.test.ts > V-6 step 4: an import or require after a spread is read, not taken for a property (#144) -->

It refuses a `require(...)` call in code (a property such as `x.require(...)` is not one), `import(` with anything but
one string literal, `import x = ...`,
`import defer`, `import.<name>` other than `import.meta`, and a decorated import or export declaration. <!-- verified-by: tools/verify/imports.test.ts > A: require and unrecognised import tokens fail --> <!-- verified-by: tools/verify/source.test.ts > V-6 step 4: an import or require after a spread is read, not taken for a property (#144) --> <!-- verified-by: tools/verify/source.test.ts > V-6 step 3: a dynamic import is accepted only with exactly one string literal --> <!-- verified-by: tools/verify/source.test.ts > V-6 step 3: import x = require(...) and import x = A.B are refused as unrecognised imports --> <!-- verified-by: tools/verify/source.test.ts > V-6 step 3: import defer is refused as an unrecognised import --> <!-- verified-by: tools/verify/source.test.ts > V-6 step 3: import.source(...), import.defer(...) and any import.<name> but meta are refused --> <!-- verified-by: tools/verify/source.test.ts > V-6 step 4: a decorated import or export declaration is refused (review P3-1) -->

A relative `<spec>` uses only `A-Z a-z 0-9 . _ / -` and names an existing `.ts` file inside `src/`, exactly as it is
spelled on disk and through no symlink; a `%`, a backslash or a tab fails first. A bare package name fails (no
dependencies, ADR 0002). <!-- verified-by: tools/verify/imports.test.ts > B: resolveImport reports each rejection --> <!-- verified-by: tools/verify/imports.test.ts > B: resolveImport rejects % and backslash before anything else --> <!-- verified-by: tools/verify/imports.test.ts > B: resolveImport refuses a path through a symlink --> <!-- verified-by: tools/verify/imports.test.ts > B: a tab in a relative specifier is rejected --> <!-- verified-by: tools/verify/g1-modules.test.ts > C: each broken fixture reports exactly one violation -->

### No loading behind the scanner's back

`G1-loading`: G1 fails on the identifiers `process`, `globalThis`, `global`, `eval`, `Function`, `getBuiltinModule`,
`createRequire` and `dlopen`, on `.constructor`, a `constructor:` key or `['constructor']`, and on
regular-expression literals (use `new RegExp(...)`); the loading names count in bracket strings and after `...` too. <!-- verified-by: tools/verify/imports.test.ts > A: scanSource reports each hazard and ignores property access and strings --> <!-- verified-by: tools/verify/imports.test.ts > A: spread and constructor keys are hazards --> <!-- verified-by: tools/verify/g1-modules.test.ts > C: each broken fixture reports exactly one violation -->

`main.ts`, the composition root, may read `process.env` and `process.argv`; any other use of `process` there fails,
`process.binding(...)` and `process['env']` included. <!-- verified-by: tools/verify/g1-modules.test.ts > F: main.ts may read process.env and process.argv, nothing else of process, and a directory named *.ts is outside the layout --> <!-- verified-by: tools/verify/imports.test.ts > A: spread and constructor keys are hazards --> <!-- verified-by: tools/verify/g1-modules.test.ts > C: each broken fixture reports exactly one violation -->

The tests run Node with `--disallow-code-generation-from-strings`: there `Function` from a string throws, and a test
fails when its run lacks the flag. <!-- verified-by: tools/verify/runtime.test.ts > code generation from strings is disabled -->

### G1: modules, components and faces

`G1-module-edge`: an import between two modules is an edge of `modules`. A type-only import, a re-export and a dynamic
import count as imports. <!-- verified-by: tools/verify/g1-modules.test.ts > C: each broken fixture reports exactly one violation -->

`G1-past-face`: an import between modules, or between lending components, targets the other side's `index.ts`
(`commons/index.ts` for `commons`). <!-- verified-by: tools/verify/g1-modules.test.ts > C: each broken fixture reports exactly one violation -->

`G1-component-edge`: an import between lending components, `root` included, is an edge of `lending-components`, and so
is an import from `root` to another module. <!-- verified-by: tools/verify/g1-modules.test.ts > C: each broken fixture reports exactly one violation -->

`G1-database-import`: a module's face imports its `database.ts` and wires it, and its infrastructure may import it as
`import type`; an import of another module's `database.ts`, and a re-export of one, fail. <!-- verified-by: tools/verify/g1-modules.test.ts > B: the good project has no G1 violations --> <!-- verified-by: tools/verify/g1-modules.test.ts > C: each broken fixture reports exactly one violation -->

`G1-manifest-import`: `module.ts` imports nothing, and a face may not re-export it, by `export ... from`, by a local
export or as its default export. <!-- verified-by: tools/verify/g1-modules.test.ts > C: each broken fixture reports exactly one violation -->

`G1-cycle`: a cycle of value imports between files fails, naming the files; type-only imports make no cycle. <!-- verified-by: tools/verify/g1-modules.test.ts > C: each broken fixture reports exactly one violation --> <!-- verified-by: tools/verify/imports.test.ts > C: the ok fixture graph has the exact edges and no value cycle --> <!-- verified-by: tools/verify/imports.test.ts > D: the cycle fixture reports exactly one value cycle -->

`G1-container` reads no code: the container diagram in `docs/architecture/README.md` shows each app that ships in
`apps/`, and the entry-point file it names for an app is a regular file. <!-- verified-by: tools/verify/containers.test.ts > C4 checks the displayed boxes, Git inventory and entry files -->

### G2: layers and built-ins

`G2-layer-edge`: inside one component, an import from one layer to another is an edge of `layers`. <!-- verified-by: tools/verify/g2-layers.test.ts > B: each broken fixture reports exactly one violation -->

The public face and the database factory are not layers: the source layout gives them no layer. <!-- verified-by: tools/verify/g1-modules.test.ts > A: locate follows the source layout table -->

`G2-builtin`: each layer uses only the built-ins [layers](../architecture/layers.md) allows it; `infrastructure` may
import `node:sqlite` only as `import type`, `web` may import `node:http`, and `database.ts` may not re-export
`node:sqlite`. Outside the layers,
`commons` imports no built-in and `main.ts` only `node:fs` (D46). <!-- verified-by: tools/verify/all.test.ts > E: the real repository parses its contracts and passes --> <!-- verified-by: tools/verify/g2-layers.test.ts > B: each broken fixture reports exactly one violation --> <!-- verified-by: tools/verify/g2-layers.test.ts > A: the good project has no G2 violations -->

`G2-own-face`: a layer may not import its own component's `index.ts`; the face is for other components, and going
through it would hide a layer violation. <!-- verified-by: tools/verify/g2-layers.test.ts > B: each broken fixture reports exactly one violation -->

## Code shapes G3 and G4 read

### Event manifest (G3)

`G3-manifest-shape`: a module's `module.ts` holds one literal in this shape and nothing else; an import in it fails `G1-manifest-import`. The block
below is a step of this page: G3's own manifest reader reads it, and a module's real manifest lists each of its
entries. <!-- verified-by: tools/verify/g3-events.test.ts > B: each broken fixture reports exactly one violation --> <!-- verified-by: tools/verify/g1-modules.test.ts > C: each broken fixture reports exactly one violation --> <!-- verified-by: tools/verify/source-rules.test.ts > slice 4f: the g3-manifest check reads the example with the G3 reader and holds it to a real manifest -->

```ts doc:check=g3-manifest
export const manifest = {
  publishes: { patron: ['BookPlacedOnHold', 'BookHoldCanceled'], book: ['BookDuplicateHoldFound'] },
  handles: { book: ['BookPlacedOnHold', 'BookHoldCanceled'], patron: ['BookDuplicateHoldFound'] },
} as const
```

The keys of `publishes` and `handles` are components of that module, and their values arrays of event names as string
literals. Any other shape fails `G3-manifest-shape`, and so do a template literal anywhere in the file, a component
listed twice in one section and a file the scanner cannot read. <!-- verified-by: tools/verify/g3-events.test.ts > B: each broken fixture reports exactly one violation --> <!-- verified-by: tools/verify/g3-events.test.ts > G3: an unreadable manifest is a violation -->

`G3-manifest-component`: a manifest names only its own module's components. <!-- verified-by: tools/verify/g3-events.test.ts > B: each broken fixture reports exactly one violation -->

`G3-event-edge`: the manifests and the `events` contract are equal in both directions; a publish or a handler in one
and not the other fails. <!-- verified-by: tools/verify/g3-events.test.ts > B: each broken fixture reports exactly one violation -->

`G3-module-missing`: once a module's `index.ts` exists, its `module.ts` must exist too. <!-- verified-by: tools/verify/g3-events.test.ts > B: each broken fixture reports exactly one violation -->

`G3-publisher-owner`: a production file may request only the publisher its grant names, with two literal owner names;
a name in a variable fails even in a granted file, and so does the factory read as a value or by a bracket string. <!-- verified-by: tools/verify/g3-events.test.ts > B: each broken fixture reports exactly one violation --> <!-- verified-by: tools/verify/configured-node.test.ts > a change only to newsroom source trips the corresponding configured gate -->

### SQL (G4)

`G4-sql-tag`: an owner runs SQL only as a template tagged exactly `db.sql`, as in
`` db.sql`SELECT version FROM books WHERE id = ${id}` ``, where `${ ... }` stands for a bound value; a tag with type
arguments or an alias fails. <!-- verified-by: tools/verify/g4-data.test.ts > B: each broken fixture reports exactly one violation --> <!-- verified-by: tools/verify/imports.test.ts > A: sql-tagged templates are recorded with ? placeholders --> <!-- verified-by: tools/verify/imports.test.ts > A: a non-tagged sql access or sql string is recorded as a misuse -->

`G4-table-owner`: each table a statement names, after `FROM` (a comma list too), `JOIN`, in a subquery or in a quoted
string, is a table its owner has in `data`; a table not in `data` fails, and a `WITH` name may not shadow one. <!-- verified-by: tools/verify/g4-data.test.ts > B: each broken fixture reports exactly one violation --> <!-- verified-by: tools/verify/g4-data.test.ts > G4 reads grouped tables, subqueries and window clauses against the diagram -->

`G4-sql-unreadable`: SQL G4 cannot analyse fails: `ATTACH`, `PRAGMA`, `load_extension`, a comment, a backslash, a
quoted or dynamic identifier, a statement it does not know, more than one statement, SQLite metadata names, connection
counter calls and control characters. <!-- verified-by: tools/verify/g4-data.test.ts > B: each broken fixture reports exactly one violation --> <!-- verified-by: tools/verify/g4-data.test.ts > G4 reads grouped tables, subqueries and window clauses against the diagram -->

`G4-factory-call`: `.exec` and `.prepare` (also as `.exec?.(`) run only in the module's `database.ts`, each with a
string literal, and an `sql` template only in a file that owns tables, not in `main.ts` or `commons`. <!-- verified-by: tools/verify/g4-data.test.ts > B: each broken fixture reports exactly one violation --> <!-- verified-by: tools/verify/imports.test.ts > A: .exec, .prepare and their bracket strings are recorded -->

## The C# app (P9-6)

[Source rules: the C# app and background](source-rules-notes.md)
