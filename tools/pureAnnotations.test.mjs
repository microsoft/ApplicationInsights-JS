import assert from "node:assert/strict";
import MagicString from "magic-string";
import { SourceMapConsumer, SourceMapGenerator } from "source-map";
import { canonicalizePureAnnotations } from "./pureAnnotations.mjs";
import { generateSourceMap } from "./updateDistEsm/sourceMaps.mjs";

var invalidExpressions = [
    "null",
    "true",
    "false",
    "\"string\"",
    "'string'",
    "42",
    "42n",
    "0xff",
    "0b1010",
    "0o755",
    "1.5e2",
    "/regex/",
    "`template`",
    "[]",
    "{}",
    "function () {}",
    "() => 1",
    "class {}",
    "identifier",
    "!factory()",
    "left + right",
    "condition ? left : right",
    "(factory(), identifier)",
    "(factory())",
    "((factory)())"
];

invalidExpressions.forEach(function (expression) {
    var input = "var value = ( /* @__PURE__ */ " + expression + ");";
    var expected = "var value = (" + expression + ");";
    assert.equal(canonicalizePureAnnotations(input), expected, "removes PURE from " + expression);
});

var validCases = [
    {
        expected: "var value = (/*#__PURE__*/factory());",
        input: "var value = ( /*#__PURE__*/ factory());"
    },
    {
        expected: "var value = (/*@__PURE__*/new Factory());",
        input: "var value = ( /* @__PURE__ */ new Factory());"
    },
    {
        expected: "var value = /*#__PURE__*/namespace.factory();",
        input: "var value = /* #__PURE__ */ namespace.factory();"
    },
    {
        expected: "var value = /*#__PURE__*/(function () {})();",
        input: "var value = /* #__PURE__ */ (function () {})();"
    },
    {
        expected: "var value = /*#__PURE__*/(0, factory)();",
        input: "var value = /* #__PURE__ */ (0, factory)();"
    },
    {
        expected: "var value = (/*#__PURE__*/factory().value);",
        input: "var value = ( /* #__PURE__ */ factory().value);"
    },
    {
        expected: "var value = (/*@__PURE__*/factory?.());",
        input: "var value = ( /* @__PURE__ */ factory?.());"
    },
    {
        expected: "var value = (/*#__PURE__*/new Factory().value);",
        input: "var value = ( /* #__PURE__ */ new Factory().value);"
    },
    {
        expected: "export var value = (/*#__PURE__*/factory());",
        input: "export var value = ( /* #__PURE__ */ \nfactory());"
    }
];

validCases.forEach(function (testCase) {
    assert.equal(canonicalizePureAnnotations(testCase.input), testCase.expected, "preserves PURE on call/new");
});

var untouchedCases = [
    "var value = \"(/*#__PURE__*/ literal)\";",
    "var value = '/*@__PURE__*/ null';",
    "var value = `/*#__PURE__*/ false`;",
    "// /*#__PURE__*/ null\nvar value = null;",
    "/* an ordinary comment */ var value = null;",
    "var value = 42;"
];

untouchedCases.forEach(function (code) {
    assert.equal(canonicalizePureAnnotations(code), code, "leaves non-annotation text unchanged");
});

assert.throws(function () {
    canonicalizePureAnnotations("var = /* #__PURE__ */ invalid;");
}, SyntaxError, "surfaces invalid generated JavaScript");

validCases.forEach(function (testCase) {
    var normalized = canonicalizePureAnnotations(testCase.input);
    assert.equal(canonicalizePureAnnotations(normalized), normalized, "normalization is idempotent");
});

// Both valid and invalid annotations can remove whitespace, including newlines.
[
    "export var value = ( /* #__PURE__ */ \nfactory());\nexport var after = 'marker';",
    "export var value = ( /* @__PURE__ */ \n42);\nexport var after = 'marker';"
].forEach(function (code) {
    var edits = new MagicString(code);
    var normalized = canonicalizePureAnnotations(code, edits);
    assert.equal(edits.toString(), normalized, "Records exactly the normalization edits");
    var map = new SourceMapConsumer(generateSourceMap(edits, "fixture.js", null));
    var index = normalized.indexOf("'marker'");
    var lines = normalized.substring(0, index).split("\n");
    var actual = map.originalPositionFor({ line: lines.length, column: lines[lines.length - 1].length });
    assert.equal(actual.line, 3, "Maps the statement after a removed newline");
    assert.equal(actual.column, 19, "Preserves its original column");
});

// Compiler-generated helpers stay unmapped, and absent source content is not fabricated.
var sparseCode = "mapped(); helper();\n";
var sparseMap = new SourceMapGenerator({ file: "fixture.js", sourceRoot: "../src" });
sparseMap.addMapping({ generated: { line: 1, column: 0 }, original: { line: 2, column: 4 }, source: "fixture.ts" });
sparseMap.addMapping({ generated: { line: 1, column: 10 } });
var sparseEdits = new MagicString(sparseCode).prepend("// banner\n");
var composedSparseMap = JSON.parse(generateSourceMap(sparseEdits, "fixture.js", sparseMap.toJSON()));
var sparseConsumer = new SourceMapConsumer(composedSparseMap);
assert.deepEqual(sparseConsumer.originalPositionFor({ line: 2, column: 0 }), {
    source: "../src/fixture.ts", line: 2, column: 4, name: null
});
assert.equal(sparseConsumer.originalPositionFor({ line: 2, column: 10 }).source, null, "Does not map generated helpers");
assert.equal(sparseConsumer.originalPositionFor({ line: 1, column: 0 }).source, null, "Does not map inserted banners");
assert.equal(composedSparseMap.sourcesContent, undefined, "Does not invent missing TypeScript content");

console.log("PURE annotation normalization tests passed");
