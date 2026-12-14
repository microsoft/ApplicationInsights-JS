import { readFileSync } from "fs";
import { basename } from "path";
import { SourceMapConsumer, SourceMapGenerator } from "source-map";

export function readSourceMap(filename) {
    try {
        return JSON.parse(readFileSync(filename, "utf8"));
    } catch (error) {
        if (error.code === "ENOENT") {
            return null;
        }
        throw new Error("Unable to read source map " + filename + ": " + error.message);
    }
}

/** Compose an edit map with the compiler map, keeping untraceable generated code unmapped. */
export function generateSourceMap(theString, inputFile, originalMap) {
    const file = basename(inputFile);
    const editMap = theString.generateMap({ source: file, file, includeContent: true, hires: true });
    if (!originalMap) {
        // Without an input map, the only known source is the input JavaScript.
        return editMap.toString();
    }

    const edits = new SourceMapConsumer(editMap.toString());
    const original = new SourceMapConsumer(originalMap);
    const result = new SourceMapGenerator({ file });
    edits.eachMapping((mapping) => {
        const generated = { line: mapping.generatedLine, column: mapping.generatedColumn };
        const traced = mapping.originalLine === null ? null : original.originalPositionFor({
            line: mapping.originalLine,
            column: mapping.originalColumn
        });
        if (traced && traced.source !== null) {
            result.addMapping({
                generated,
                original: { line: traced.line, column: traced.column },
                source: traced.source,
                name: traced.name
            });
        } else {
            result.addMapping({ generated });
        }
    });
    original.sources.forEach((source) => {
        const content = original.sourceContentFor(source, true);
        if (content !== null) {
            result.setSourceContent(source, content);
        }
    });
    return result.toString();
}