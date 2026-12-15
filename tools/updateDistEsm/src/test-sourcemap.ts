import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { rollup } from "rollup";
import { SourceMapConsumer } from "source-map";
import ts from "typescript";

const root = path.resolve(__dirname, "../../..");
const packageRequire = createRequire(path.join(root, "AISKU/package.json"));

// Load the production build helpers, rather than duplicating their transformations.
async function loadBuildModule(filename: string): Promise<any> {
    const bundle = await rollup({
        input: path.join(root, filename),
        external: (id) => !id.startsWith(".") && !path.isAbsolute(id)
    });
    try {
        const generated = await bundle.generate({ format: "cjs", exports: "named" });
        const output = generated.output[0];
        assert.equal(output.type, "chunk");
        const module = { exports: {} };
        // Keep RegExp in the host realm for build plugins that use instanceof RegExp.
        const evaluate = vm.runInThisContext("(function (exports, module, require, __dirname) {\n" + output.code + "\n})");
        evaluate(
            module.exports,
            module,
            (id: string) => id.startsWith(".") ? createRequire(path.join(root, filename))(id) : packageRequire(id),
            path.dirname(path.join(root, filename))
        );
        return module.exports;
    } finally {
        await bundle.close();
    }
}

function position(code: string, text: string) {
    const index = code.indexOf(text);
    assert.notEqual(index, -1, "Fixture contains " + text);
    const lines = code.substring(0, index).split("\n");
    return { line: lines.length, column: lines[lines.length - 1].length };
}

function assertMapped(code: string, map: any, text: string, original: string, sourceSuffix: string) {
    const consumer = new SourceMapConsumer(map);
    const actual = consumer.originalPositionFor(position(code, text));
    const expected = position(original, text);
    assert.ok(actual.source && actual.source.endsWith(sourceSuffix), JSON.stringify(actual));
    assert.equal(actual.line, expected.line, "Original line for " + text);
    assert.equal(actual.column, expected.column, "Original column for " + text);
    assert.equal(consumer.sourceContentFor(actual.source), original, "Original TypeScript is embedded");
}

function writeFixture(filename: string, source: string, sourceRoot?: string) {
    const emitted = ts.transpileModule(source, {
        fileName: path.basename(filename).replace(/\.js$/, ".ts"),
        compilerOptions: {
            target: ts.ScriptTarget.ES5,
            module: ts.ModuleKind.ES2015,
            sourceMap: true,
            sourceRoot,
            inlineSources: true,
            importHelpers: true,
            noEmitHelpers: true
        }
    });
    assert.ok(emitted.sourceMapText, "Compiler emits a source map");
    fs.writeFileSync(filename, emitted.outputText);
    fs.writeFileSync(filename + ".map", emitted.sourceMapText);
}

function normalizeWithGrunt(files: string[]): Promise<void> {
    return new Promise((resolve, reject) => {
        const register = createRequire(__filename)(path.join(root, "tools/grunt-tasks/fixPureAnnotations.js"));
        register({
            registerMultiTask(name: string, description: string, task: any) {
                task.call({
                    filesSrc: files,
                    async: () => (success?: boolean) => success === false ? reject(new Error("Grunt normalization failed")) : resolve()
                });
            },
            file: {
                exists: fs.existsSync,
                read: (filename: string) => fs.readFileSync(filename, "utf8"),
                write: fs.writeFileSync
            },
            log: { warn: console.warn, error: console.error, ok: console.log }
        });
    });
}

async function main() {
    const { updateDistEsmFiles } = await loadBuildModule("tools/updateDistEsm/updateDistEsm.js");
    const { createConfig } = await loadBuildModule("rollup.base.config.js");
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "ai-source-maps-"));
    const previousDirectory = process.cwd();
    try {
        process.chdir(directory);
        fs.mkdirSync("dist-es5/nested", { recursive: true });
        const source = [
            "import { Base } from './Base';",
            "declare function dynamicProto(type: any, instance: any, callback: any): void;",
            "export interface Options { label: string; }",
            "export class Example extends Base {",
            "    constructor() {",
            "        super();",
            "        dynamicProto(Example, this, () => {});",
            "    }",
            "    public stub(): void {",
            "        // @DynamicProtoStub -- removed during packaging",
            "    }",
            "}",
            "export function calculate(value: number): number {",
            "    return value + 1;",
            "}",
            "export const version = '#version#';"
        ].join("\n");
        const emitted = ts.transpileModule(source, {
            fileName: "example.ts",
            compilerOptions: {
                target: ts.ScriptTarget.ES5,
                module: ts.ModuleKind.ES2015,
                sourceMap: true,
                inlineSources: true,
                importHelpers: true,
                noEmitHelpers: true
            }
        });
        assert.ok(emitted.sourceMapText, "Compiler emits a source map");
        const inputMap = JSON.parse(emitted.sourceMapText);
        inputMap.sources = ["../../src/nested/example.ts"];
        fs.writeFileSync("dist-es5/nested/example.js", emitted.outputText);
        fs.writeFileSync("dist-es5/nested/example.js.map", JSON.stringify(inputMap));
        const banner = "/*!\n * Source map regression fixture\n */";
        updateDistEsmFiles({ "#version#": "1.2.3" }, banner);

        let code = fs.readFileSync("dist-es5/nested/example.js", "utf8");
        let map = JSON.parse(fs.readFileSync("dist-es5/nested/example.js.map", "utf8"));
        assert.ok(code.includes("@microsoft/applicationinsights-shims"), "Rewrites tslib imports");
        assert.ok(code.includes("Example.__ieDyn=1;"), "Adds the IE workaround");
        assert.ok(!code.includes("@DynamicProtoStub"), "Removes dynamic prototype stubs");
        assert.ok(code.includes("1.2.3"), "Replaces the version");
        assertMapped(code, map, "return value + 1;", source, "src/nested/example.ts");
        assert.equal(map.file, "example.js", "Map file identifies the generated JavaScript");
        assert.ok(map.sources.every((name: string) => name.endsWith(".ts")), "Does not retain intermediate JavaScript sources");

        updateDistEsmFiles({}, banner);
        code = fs.readFileSync("dist-es5/nested/example.js", "utf8");
        map = JSON.parse(fs.readFileSync("dist-es5/nested/example.js.map", "utf8"));
        assertMapped(code, map, "return value + 1;", source, "src/nested/example.ts");

        // A missing map cannot honestly be reconstructed as TypeScript.
        fs.writeFileSync("dist-es5/no-map.js", "export var value = 42;\n");
        updateDistEsmFiles({}, banner, false, false);
        const fallbackMap = JSON.parse(fs.readFileSync("dist-es5/no-map.js.map", "utf8"));
        assert.deepEqual(fallbackMap.sources, ["no-map.js"]);
        assert.equal(fallbackMap.sourcesContent[0], "export var value = 42;\n");

        const starSource = [
            "import * as tslib_1 from \"tslib\";",
            "export function merge(value: object): object {",
            "    return tslib_1.__assign({}, value);",
            "}"
        ].join("\r\n");
        writeFixture("dist-es5/star.js", starSource, "https://example.test/tag/src/");
        updateDistEsmFiles({}, banner);
        const starCode = fs.readFileSync("dist-es5/star.js", "utf8");
        const starMap = JSON.parse(fs.readFileSync("dist-es5/star.js.map", "utf8"));
        assert.ok(starCode.includes("__assignFn({}, value)"), "Rewrites namespace tslib usage");
        assertMapped(starCode, starMap, "value);", starSource, "tag/src/star.ts");

        const pureSource = [
            "declare function factory(): number;",
            "export const value = ( /* #__PURE__ */",
            "factory());",
            "export function after(): string {",
            "    return \"source-map-marker\";",
            "}"
        ].join("\n");
        writeFixture("dist-es5/pure.js", pureSource);
        await normalizeWithGrunt(["dist-es5/pure.js", "dist-es5/pure.js.map"]);
        const pureCode = fs.readFileSync("dist-es5/pure.js", "utf8");
        const pureMap = JSON.parse(fs.readFileSync("dist-es5/pure.js.map", "utf8"));
        pureMap.sources = ["../src/nested/pure.ts"];
        fs.writeFileSync("dist-es5/pure.js.map", JSON.stringify(pureMap));
        assert.ok(pureCode.includes("(/*#__PURE__*/factory())"), "Runs the real Grunt normalization task");
        assertMapped(pureCode, pureMap, "\"source-map-marker\"", pureSource, "pure.ts");
        await normalizeWithGrunt(["dist-es5/pure.js"]);
        assert.equal(fs.readFileSync("dist-es5/pure.js.map", "utf8"), JSON.stringify(pureMap), "Unchanged PURE code keeps its map");

        // Exercise the real bundled/minified and browser configuration paths, without writing bundles.
        updateDistEsmFiles({}, banner);
        const configs = createConfig(banner, {
            namespace: "Fixture",
            version: "1.2.3",
            node: { entryPoint: "pure", outputName: "pure" },
            browser: { entryPoint: "pure", outputName: "pure" }
        }, []);
        for (const config of configs.slice(0, 4)) {
            const bundle = await rollup(config);
            try {
                const generated = await bundle.generate(config.output);
                const chunk = generated.output[0];
                assert.equal(chunk.type, "chunk");
                assertMapped(chunk.code, chunk.map, "\"source-map-marker\"", pureSource, "pure.ts");
            } finally {
                await bundle.close();
            }
        }

        // Force a multiline edit in the actual final Rollup pass; normal builds may already be canonical.
        const purePlugin = configs[0].plugins.find((plugin: any) => plugin.name === "fix-pure-annotations");
        const pluginInput = "export var value = ( /* #__PURE__ */ \nfactory());\nexport var after = 'marker';";
        const transformed = purePlugin.renderChunk(pluginInput);
        const pluginConsumer = new SourceMapConsumer(transformed.map.toString());
        const pluginPosition = pluginConsumer.originalPositionFor(position(transformed.code, "'marker'"));
        assert.equal(pluginPosition.line, 3);
        assert.equal(pluginPosition.column, 19);

        // Invalid compiler maps must not silently produce misleading TypeScript mappings.
        const invalidCode = "export var invalid = 1;\n";
        fs.writeFileSync("dist-es5/invalid.js", invalidCode);
        fs.writeFileSync("dist-es5/invalid.js.map", "{ invalid JSON");
        assert.throws(() => updateDistEsmFiles({}, banner, false, false), /invalid\.js\.map/);
        assert.equal(fs.readFileSync("dist-es5/invalid.js", "utf8"), invalidCode, "Validates maps before rewriting JavaScript");
        console.log("Source map updater regression tests passed");
    } finally {
        process.chdir(previousDirectory);
        fs.rmSync(directory, { recursive: true, force: true });
    }
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});