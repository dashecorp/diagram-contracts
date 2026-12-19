// The Java fact reader (ADR 0009, "Reader" and "No javac plugins"). It parses, and only parses, exactly the files of
// the committed javac file list with the JDK's compiler tree API (JavacTask.parse(), never analyze or generate), and
// prints their facts as escaped, size-limited JSON on stdout: per file its module (name, requires, exports) or its
// package, single-type imports and top-level type declarations. tools/verify/engine/java-extraction.ts reads that
// JSON. It fails closed, with a message on stderr and exit status 1, on a parse error, a tree form it does not know, a
// qualified name in code, an on-demand, static or module import, a list entry that is absent, a link, outside the
// root or not a .java file, and a configured module with no module-info.java.
//
// It runs only in CI and the worker VM (D24), compiled and run with -proc:none, an empty -classpath and
// --processor-path outside the checkout, and a working directory outside the tree. Usage:
//   java -cp <dir> FactReader <java root> <javac file list> <module>...
import com.sun.source.tree.ClassTree;
import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.tree.DirectiveTree;
import com.sun.source.tree.ExportsTree;
import com.sun.source.tree.ExpressionTree;
import com.sun.source.tree.IdentifierTree;
import com.sun.source.tree.ImportTree;
import com.sun.source.tree.LineMap;
import com.sun.source.tree.MemberSelectTree;
import com.sun.source.tree.ModuleTree;
import com.sun.source.tree.PackageTree;
import com.sun.source.tree.RequiresTree;
import com.sun.source.tree.Tree;
import com.sun.source.util.JavacTask;
import com.sun.source.util.SourcePositions;
import com.sun.source.util.TreeScanner;
import com.sun.source.util.Trees;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.regex.Pattern;
import javax.tools.Diagnostic;
import javax.tools.DiagnosticCollector;
import javax.tools.JavaCompiler;
import javax.tools.JavaFileObject;
import javax.tools.StandardJavaFileManager;
import javax.tools.ToolProvider;

// A deprecation in a later JDK must not fail the -Werror compile of this tool; the API used is the stable tree API.
@SuppressWarnings("deprecation")
public final class FactReader {
    /** The most JSON the reader prints; the adapter refuses more too. */
    static final int MAX_OUTPUT = 1 << 20;
    static final int MAX_LIST_BYTES = 1 << 20;
    static final long MAX_FILE_BYTES = 1 << 20;
    static final int MAX_FILES = 4096;

    /** A list entry: plain ASCII segments (SAFE_NAME in tools/verify/engine/build-tree.ts), ending in .java. */
    static final Pattern ENTRY = Pattern.compile("[A-Za-z0-9_][A-Za-z0-9_.-]*(/[A-Za-z0-9_][A-Za-z0-9_.-]*)*\\.java");
    /** A module or package name: lower-case ASCII parts. */
    static final Pattern LOWER_NAME = Pattern.compile("[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)*");
    /** An imported name: ASCII Java identifiers. */
    static final Pattern IMPORT_NAME = Pattern.compile("[A-Za-z_][A-Za-z0-9_]*(\\.[A-Za-z_][A-Za-z0-9_]*)+");
    static final Pattern TYPE_NAME = Pattern.compile("[A-Za-z_][A-Za-z0-9_]*");
    static final String MODULE_INFO = "module-info.java";

    /** The tree kinds the reader knows in a type declaration; any other kind fails (fail closed). Kept by name, so a
     * kind this JDK lacks is simply never matched. SYNCHRONIZED is left out on purpose (no threads, ADR 0009). */
    static final Set<String> KNOWN = Set.of(
        "CLASS", "INTERFACE", "ENUM", "RECORD", "MODIFIERS", "ANNOTATION", "TYPE_PARAMETER", "VARIABLE", "METHOD",
        "BLOCK", "IDENTIFIER", "MEMBER_SELECT", "MEMBER_REFERENCE", "METHOD_INVOCATION", "NEW_CLASS", "NEW_ARRAY",
        "LAMBDA_EXPRESSION", "PARAMETERIZED_TYPE", "ARRAY_TYPE", "ARRAY_ACCESS", "PRIMITIVE_TYPE",
        "UNBOUNDED_WILDCARD", "EXTENDS_WILDCARD", "SUPER_WILDCARD", "UNION_TYPE", "INTERSECTION_TYPE", "TYPE_CAST",
        "INSTANCE_OF", "PARENTHESIZED", "CONDITIONAL_EXPRESSION", "ASSIGNMENT",
        "MULTIPLY_ASSIGNMENT", "DIVIDE_ASSIGNMENT", "REMAINDER_ASSIGNMENT", "PLUS_ASSIGNMENT", "MINUS_ASSIGNMENT",
        "LEFT_SHIFT_ASSIGNMENT", "RIGHT_SHIFT_ASSIGNMENT", "UNSIGNED_RIGHT_SHIFT_ASSIGNMENT", "AND_ASSIGNMENT",
        "XOR_ASSIGNMENT", "OR_ASSIGNMENT",
        "POSTFIX_INCREMENT", "POSTFIX_DECREMENT", "PREFIX_INCREMENT", "PREFIX_DECREMENT", "UNARY_PLUS", "UNARY_MINUS",
        "BITWISE_COMPLEMENT", "LOGICAL_COMPLEMENT",
        "MULTIPLY", "DIVIDE", "REMAINDER", "PLUS", "MINUS", "LEFT_SHIFT", "RIGHT_SHIFT", "UNSIGNED_RIGHT_SHIFT",
        "LESS_THAN", "GREATER_THAN", "LESS_THAN_EQUAL", "GREATER_THAN_EQUAL", "EQUAL_TO", "NOT_EQUAL_TO", "AND", "XOR",
        "OR", "CONDITIONAL_AND", "CONDITIONAL_OR",
        "INT_LITERAL", "LONG_LITERAL", "FLOAT_LITERAL", "DOUBLE_LITERAL", "BOOLEAN_LITERAL", "CHAR_LITERAL",
        "STRING_LITERAL", "NULL_LITERAL",
        "EXPRESSION_STATEMENT", "RETURN", "IF", "FOR_LOOP", "ENHANCED_FOR_LOOP", "WHILE_LOOP", "DO_WHILE_LOOP",
        "BREAK", "CONTINUE", "THROW", "TRY", "CATCH", "SWITCH", "SWITCH_EXPRESSION", "CASE", "YIELD",
        "EMPTY_STATEMENT", "LABELED_STATEMENT", "ASSERT",
        "BINDING_PATTERN", "DECONSTRUCTION_PATTERN", "DEFAULT_CASE_LABEL", "CONSTANT_CASE_LABEL",
        "PATTERN_CASE_LABEL", "ANY_PATTERN");
    /** The top-level type declarations a file may hold. */
    static final Set<String> TYPE_KINDS = Set.of("CLASS", "INTERFACE", "ENUM", "RECORD");

    private FactReader() {
    }

    /** A refusal: the reader prints its message and exits 1. */
    static final class Refused extends Exception {
        private static final long serialVersionUID = 1L;

        Refused(String message) {
            super(message);
        }
    }

    public static void main(String[] args) {
        int status;
        try {
            byte[] out = run(args).getBytes(StandardCharsets.US_ASCII);
            if (out.length > MAX_OUTPUT) {
                throw new Refused("the facts are " + out.length + " bytes, over the limit of " + MAX_OUTPUT);
            }
            System.out.write(out, 0, out.length);
            System.out.flush();
            status = System.out.checkError() ? 2 : 0;
            if (status != 0) {
                System.err.println("java-reader: cannot write the facts to stdout");
            }
        } catch (Refused refused) {
            System.err.println("java-reader: " + refused.getMessage());
            status = 1;
        } catch (IOException | RuntimeException error) {
            System.err.println("java-reader: failed: " + error);
            status = 2;
        } catch (StackOverflowError error) {
            // Very deep nesting overflows the tree walk: a refusal, with a clear message (review P3-4).
            System.err.println("java-reader: a tree nested too deeply to read");
            status = 1;
        }
        System.exit(status);
    }

    static String run(String[] args) throws Refused, IOException {
        if (args.length < 3) {
            throw new Refused("usage: FactReader <java root> <javac file list> <module>...");
        }
        Path given = Path.of(args[0]);
        if (!given.isAbsolute() || !Files.isDirectory(given, LinkOption.NOFOLLOW_LINKS)) {
            throw new Refused("the Java root must be an absolute path to a real directory: " + args[0]);
        }
        Path root = given.toRealPath();
        // An empty class path means the working directory to javac, so the working directory must not be in the tree
        // or above it (ADR 0009).
        Path cwd = Path.of("").toAbsolutePath().toRealPath();
        if (cwd.startsWith(root) || root.startsWith(cwd)) {
            throw new Refused("the working directory must be outside the Java tree: " + cwd);
        }
        Set<String> modules = new TreeSet<>();
        for (int at = 2; at < args.length; at++) {
            if (!LOWER_NAME.matcher(args[at]).matches() || !modules.add(args[at])) {
                throw new Refused("a configured module name is not a plain lower-case name, or is given twice: " + args[at]);
            }
        }
        List<String> entries = readList(Path.of(args[1]));
        List<Path> files = new ArrayList<>();
        for (String entry : entries) {
            files.add(checkedFile(root, entry));
        }

        // The processor path is an empty directory made here, outside the tree; nothing on it can be loaded.
        Path empty = Files.createTempDirectory("java-reader-empty-").toRealPath();
        try {
            if (empty.startsWith(root)) {
                throw new Refused("the temporary directory is inside the Java tree: " + empty);
            }
            return parseAll(root, entries, files, empty, modules);
        } finally {
            Files.delete(empty);
        }
    }

    /** The committed list: ASCII lines, each a plain relative path to a .java file, sorted and unique, ending in a newline. */
    static List<String> readList(Path list) throws Refused, IOException {
        if (!Files.isRegularFile(list, LinkOption.NOFOLLOW_LINKS)) {
            throw new Refused("the javac file list is absent, a link or not a regular file: " + list);
        }
        if (Files.size(list) > MAX_LIST_BYTES) {
            throw new Refused("the javac file list is over " + MAX_LIST_BYTES + " bytes");
        }
        byte[] bytes = Files.readAllBytes(list);
        for (byte b : bytes) {
            if (b < 0 || (b < 0x20 && b != '\n')) {
                throw new Refused("the javac file list holds a byte that is not printable ASCII or a newline");
            }
        }
        String text = new String(bytes, StandardCharsets.US_ASCII);
        if (text.isEmpty() || !text.endsWith("\n")) {
            throw new Refused("the javac file list is empty or does not end with a newline");
        }
        List<String> entries = new ArrayList<>(List.of(text.substring(0, text.length() - 1).split("\n", -1)));
        if (entries.size() > MAX_FILES) {
            throw new Refused("the javac file list has more than " + MAX_FILES + " entries");
        }
        String previous = null;
        for (String entry : entries) {
            if (!ENTRY.matcher(entry).matches()) {
                throw new Refused("a list entry outside the Java root or not a plain relative path to a .java file: \""
                    + escape(entry) + "\"");
            }
            if (previous != null && previous.compareTo(entry) >= 0) {
                throw new Refused("the javac file list is not sorted and unique at: " + entry);
            }
            previous = entry;
        }
        return entries;
    }

    /** The real file of a list entry: under the root, no link on its way, a regular file of bounded size. */
    static Path checkedFile(Path root, String entry) throws Refused, IOException {
        Path at = root;
        for (Path part : Path.of(entry)) {
            String name = part.toString();
            if (name.equals(".") || name.equals("..")) {
                throw new Refused("a list entry outside the Java root: " + entry);
            }
            at = at.resolve(name);
            if (Files.isSymbolicLink(at)) {
                throw new Refused("a link in a list entry's path: " + entry);
            }
        }
        if (!Files.isRegularFile(at, LinkOption.NOFOLLOW_LINKS)) {
            throw new Refused("a list entry is absent or not a regular file: " + entry);
        }
        if (!at.startsWith(root) || !at.toRealPath().equals(at)) {
            throw new Refused("a list entry outside the Java root: " + entry);
        }
        if (Files.size(at) > MAX_FILE_BYTES) {
            throw new Refused("a list entry is over " + MAX_FILE_BYTES + " bytes: " + entry);
        }
        return at;
    }

    static String parseAll(Path root, List<String> entries, List<Path> files, Path empty, Set<String> modules)
            throws Refused, IOException {
        JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
        if (compiler == null) {
            throw new Refused("this runtime has no system Java compiler");
        }
        // ADR 0009, "No javac plugins": no annotation processing, and both paths an empty directory outside the tree.
        List<String> options = List.of("-proc:none", "-implicit:none", "-encoding", "UTF-8",
            "-classpath", empty.toString(), "--processor-path", empty.toString());
        Map<String, String> declared = new TreeMap<>();
        StringBuilder json = new StringBuilder("{\"schema\":\"java-facts/1\",\"files\":[");
        try (StandardJavaFileManager manager = compiler.getStandardFileManager(null, Locale.ROOT, StandardCharsets.UTF_8)) {
            for (int index = 0; index < entries.size(); index++) {
                String entry = entries.get(index);
                DiagnosticCollector<JavaFileObject> diagnostics = new DiagnosticCollector<>();
                Iterable<? extends JavaFileObject> units = manager.getJavaFileObjects(files.get(index));
                JavacTask task = (JavacTask) compiler.getTask(null, manager, diagnostics, options, null, units);
                List<CompilationUnitTree> trees = new ArrayList<>();
                for (CompilationUnitTree tree : task.parse()) {
                    trees.add(tree);
                }
                // Any diagnostic about the file, a warning included, and any error at all, fails the read.
                for (Diagnostic<? extends JavaFileObject> diagnostic : diagnostics.getDiagnostics()) {
                    if (diagnostic.getSource() != null || diagnostic.getKind() == Diagnostic.Kind.ERROR) {
                        throw new Refused("a parse error in " + entry + ":" + diagnostic.getLineNumber() + ": "
                            + escape(diagnostic.getMessage(Locale.ROOT)));
                    }
                    System.err.println("java-reader: note: " + escape(diagnostic.getMessage(Locale.ROOT)));
                }
                if (trees.size() != 1) {
                    throw new Refused("javac returned " + trees.size() + " trees for " + entry);
                }
                Lines lines = new Lines(Trees.instance(task).getSourcePositions(), trees.get(0));
                if (index > 0) {
                    json.append(',');
                }
                json.append("{\"path\":").append(string(entry)).append(',');
                if (entry.equals(MODULE_INFO) || entry.endsWith("/" + MODULE_INFO)) {
                    String module = moduleFacts(entry, trees.get(0), lines, json);
                    if (declared.containsKey(module)) {
                        throw new Refused("module " + module + " is declared twice: " + declared.get(module) + ", " + entry);
                    }
                    declared.put(module, entry);
                } else {
                    sourceFacts(entry, trees.get(0), lines, json);
                }
                json.append('}');
            }
        }
        for (String module : modules) {
            if (!declared.containsKey(module)) {
                throw new Refused("configured module " + module + " has no " + MODULE_INFO + " in the javac file list");
            }
        }
        for (String module : declared.keySet()) {
            if (!modules.contains(module)) {
                throw new Refused("module " + module + " is not a configured module (" + declared.get(module) + ")");
            }
        }
        return json.append("]}\n").toString();
    }

    /** Line numbers of trees in one compilation unit. */
    static final class Lines {
        private final SourcePositions positions;
        private final CompilationUnitTree unit;
        private final LineMap map;

        Lines(SourcePositions positions, CompilationUnitTree unit) {
            this.positions = positions;
            this.unit = unit;
            this.map = unit.getLineMap();
        }

        long of(Tree tree) {
            long start = positions.getStartPosition(unit, tree);
            return start < 0 ? 1 : map.getLineNumber(start);
        }
    }

    /** module-info.java: one plain module, only requires and exports (JAVA-module holds the same allow-list). */
    static String moduleFacts(String entry, CompilationUnitTree unit, Lines lines, StringBuilder json) throws Refused {
        ModuleTree module = unit.getModule();
        if (module == null || unit.getPackage() != null || !unit.getImports().isEmpty() || !unit.getTypeDecls().isEmpty()) {
            throw new Refused(entry + " must hold one module declaration and nothing else");
        }
        if (module.getModuleType() != ModuleTree.ModuleKind.STRONG || !module.getAnnotations().isEmpty()) {
            throw new Refused(entry + ": no open module and no annotation on a module");
        }
        String name = dotted(entry, module.getName());
        if (!LOWER_NAME.matcher(name).matches()) {
            throw new Refused(entry + ": module name is not a plain lower-case name: " + name);
        }
        String[] parts = entry.split("/");
        if (parts.length < 2 || !parts[parts.length - 2].equals(name)) {
            throw new Refused(entry + ": module " + name + " must sit in a directory of its own name");
        }
        StringBuilder requires = new StringBuilder();
        StringBuilder exports = new StringBuilder();
        for (DirectiveTree directive : module.getDirectives()) {
            if (directive instanceof RequiresTree require) {
                if (require.isStatic() || require.isTransitive()) {
                    throw new Refused(entry + ":" + lines.of(directive) + ": no requires static or transitive");
                }
                String target = dotted(entry, require.getModuleName());
                if (!LOWER_NAME.matcher(target).matches()) {
                    throw new Refused(entry + ":" + lines.of(directive) + ": a required module name is not plain: " + target);
                }
                separate(requires).append("{\"name\":").append(string(target))
                    .append(",\"line\":").append(lines.of(directive)).append('}');
            } else if (directive instanceof ExportsTree export) {
                String pkg = dotted(entry, export.getPackageName());
                if (!LOWER_NAME.matcher(pkg).matches()) {
                    throw new Refused(entry + ":" + lines.of(directive) + ": an exported package name is not plain: " + pkg);
                }
                StringBuilder to = new StringBuilder();
                List<? extends ExpressionTree> targets = export.getModuleNames();
                if (targets != null) {
                    for (ExpressionTree target : targets) {
                        String reader = dotted(entry, target);
                        if (!LOWER_NAME.matcher(reader).matches()) {
                            throw new Refused(entry + ":" + lines.of(directive) + ": an export target is not plain: " + reader);
                        }
                        separate(to).append(string(reader));
                    }
                }
                separate(exports).append("{\"package\":").append(string(pkg)).append(",\"to\":[").append(to)
                    .append("],\"line\":").append(lines.of(directive)).append('}');
            } else {
                throw new Refused(entry + ":" + lines.of(directive) + ": a module directive other than requires or exports: "
                    + directive.getKind().name());
            }
        }
        json.append("\"module\":{\"name\":").append(string(name)).append(",\"line\":").append(lines.of(module))
            .append(",\"requires\":[").append(requires).append("],\"exports\":[").append(exports).append("]}");
        return name;
    }

    /** A source file: its package, its single-type imports and its top-level types, every tree of a known kind. */
    static void sourceFacts(String entry, CompilationUnitTree unit, Lines lines, StringBuilder json) throws Refused {
        if (unit.getModule() != null) {
            throw new Refused(entry + ": a module declaration outside " + MODULE_INFO);
        }
        PackageTree pkg = unit.getPackage();
        if (pkg == null) {
            throw new Refused(entry + ": a source file needs a package declaration");
        }
        if (!pkg.getAnnotations().isEmpty()) {
            throw new Refused(entry + ":" + lines.of(pkg) + ": no annotation on a package");
        }
        String name = dotted(entry, pkg.getPackageName());
        if (!LOWER_NAME.matcher(name).matches()) {
            throw new Refused(entry + ":" + lines.of(pkg) + ": the package name is not a plain lower-case name: " + name);
        }
        StringBuilder imports = new StringBuilder();
        for (ImportTree imported : unit.getImports()) {
            long line = lines.of(imported);
            if (imported.isStatic()) {
                throw new Refused(entry + ":" + line + ": a static import; name the type through a single-type import (ADR 0009)");
            }
            if (imported.isModule()) {
                throw new Refused(entry + ":" + line + ": a module import; use single-type imports (ADR 0009)");
            }
            Tree qualified = imported.getQualifiedIdentifier();
            if (!(qualified instanceof MemberSelectTree select)) {
                throw new Refused(entry + ":" + line + ": an import the reader does not know");
            }
            if (select.getIdentifier().contentEquals("*")) {
                throw new Refused(entry + ":" + line + ": an on-demand import; use single-type imports (ADR 0009)");
            }
            String target = dotted(entry, select);
            if (!IMPORT_NAME.matcher(target).matches()) {
                throw new Refused(entry + ":" + line + ": an imported name that is not plain ASCII: " + escape(target));
            }
            separate(imports).append("{\"name\":").append(string(target)).append(",\"line\":").append(line).append('}');
        }
        StringBuilder types = new StringBuilder();
        Checker checker = new Checker(entry, lines);
        for (Tree declaration : unit.getTypeDecls()) {
            String kind = declaration.getKind().name();
            if (!(declaration instanceof ClassTree type) || !TYPE_KINDS.contains(kind)) {
                throw new Refused(entry + ":" + lines.of(declaration) + ": a top-level form the reader does not know: " + kind);
            }
            String simple = type.getSimpleName().toString();
            if (!TYPE_NAME.matcher(simple).matches()) {
                throw new Refused(entry + ":" + lines.of(declaration) + ": a type name that is not plain ASCII: " + escape(simple));
            }
            checker.scan(declaration, null);
            checker.rethrow();
            separate(types).append("{\"name\":").append(string(simple)).append(",\"kind\":").append(string(kind))
                .append(",\"line\":").append(lines.of(declaration)).append('}');
        }
        json.append("\"package\":").append(string(name)).append(",\"imports\":[").append(imports)
            .append("],\"types\":[").append(types).append(']');
    }

    /** Walks a type declaration: every tree of a known kind, and no qualified name (ADR 0009). */
    static final class Checker extends TreeScanner<Void, Void> {
        private final String entry;
        private final Lines lines;
        private Refused failure;

        Checker(String entry, Lines lines) {
            this.entry = entry;
            this.lines = lines;
        }

        void rethrow() throws Refused {
            if (failure != null) {
                throw failure;
            }
        }

        @Override
        public Void scan(Tree tree, Void unused) {
            if (tree == null || failure != null) {
                return null;
            }
            String kind = tree.getKind().name();
            if (!KNOWN.contains(kind)) {
                failure = new Refused(entry + ":" + lines.of(tree) + ": a form the reader does not know: " + kind);
                return null;
            }
            if (tree instanceof MemberSelectTree select) {
                checkName(select);
            }
            return super.scan(tree, unused);
        }

        /**
         * A chain of names (a.b.C) whose root is a lower-case name and that holds two selections, or one of an
         * upper-case name, reads as a package-qualified name: refused, so every outside name is a single-type import
         * the extractor sees (ADR 0009). Conservative: a field chain such as a.b.c is refused too; this.a.b is not.
         */
        private void checkName(MemberSelectTree select) {
            List<String> names = new ArrayList<>();
            ExpressionTree at = select;
            while (at instanceof MemberSelectTree member) {
                names.add(0, member.getIdentifier().toString());
                at = member.getExpression();
            }
            if (!(at instanceof IdentifierTree rootName)) {
                return;
            }
            String first = rootName.getName().toString();
            if (first.equals("this") || first.equals("super") || first.isEmpty()) {
                return;
            }
            boolean typeRoot = first.charAt(0) >= 'A' && first.charAt(0) <= 'Z';
            String next = names.get(0);
            boolean typeNext = !next.isEmpty() && next.charAt(0) >= 'A' && next.charAt(0) <= 'Z';
            if (!typeRoot && (names.size() >= 2 || typeNext)) {
                failure = new Refused(entry + ":" + lines.of(select) + ": a qualified name " + escape(first + "." + String.join(".", names))
                    + "; name an outside type through a single-type import (ADR 0009)");
            }
        }
    }

    static String dotted(String entry, Tree name) throws Refused {
        if (name instanceof IdentifierTree identifier) {
            return identifier.getName().toString();
        }
        if (name instanceof MemberSelectTree select) {
            return dotted(entry, select.getExpression()) + "." + select.getIdentifier();
        }
        throw new Refused(entry + ": a name the reader does not know: " + (name == null ? "none" : name.getKind().name()));
    }

    static StringBuilder separate(StringBuilder list) {
        return list.length() == 0 ? list : list.append(',');
    }

    /** A JSON string, ASCII only: quote, backslash, control and non-ASCII characters escaped. */
    static String string(String value) {
        return "\"" + escape(value) + "\"";
    }

    static String escape(String value) {
        StringBuilder out = new StringBuilder(value.length() + 2);
        for (int at = 0; at < value.length(); at++) {
            char c = value.charAt(at);
            if (c == '"' || c == '\\') {
                out.append('\\').append(c);
            } else if (c < 0x20 || c > 0x7e) {
                out.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
            } else {
                out.append(c);
            }
        }
        return out.toString();
    }
}
