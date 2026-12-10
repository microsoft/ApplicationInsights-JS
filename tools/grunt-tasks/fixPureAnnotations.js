/**
 * fixPureAnnotations.js - Grunt task to canonicalize `/*#__PURE__*\/` (and
 * `/*#@__PURE__*\/`) tree-shaking annotations in the per-module `dist-es5`
 * output that is emitted by the TypeScript compiler (the package `module`
 * entry point that npm consumers import).
 *
 * Why this is needed:
 *   TypeScript emits parenthesized PURE annotations with whitespace after the
 *   opening parenthesis, e.g. `( /*#__PURE__*\/"http.")`. The wrapping
 *   parentheses are required so that older versions of Rollup / Webpack /
 *   Terser still tree-shake the constants, so they must NOT be removed.
 *   However, newer bundlers such as Rolldown (Vite 8) are stricter and reject
 *   annotations that do not apply to call or new expressions. This task parses
 *   the generated output, removes invalid annotations, and rewrites valid
 *   annotations to the canonical form `(/*#__PURE__*\/...)`.
 *
 *   The `rollup.base.config.js` `fixPureAnnotations()` plugin already performs
 *   this canonicalization for the rollup-bundled `dist/es5` / `browser` CDN
 *   outputs (the package `main` entry). This task closes the gap for the
 *   un-bundled `dist-es5` tsc output (the package `module` entry) which never
 *   passes through rollup. See issues #2736, #2763, and #2764.
 *
 * Usage in gruntfile:
 *   grunt.loadTasks("./tools/grunt-tasks");
 *   grunt.registerTask("mytask", ["fix-pure:mypackage"]);
 *
 * Config example:
 *   "fix-pure": {
 *       "mypackage": {
 *           src: ["dist-es5/**\/*.js"]
 *       }
 *   }
 */
module.exports = function (grunt) {
    "use strict";

    var MagicString = require("magic-string");

    grunt.registerMultiTask("fix-pure", "Normalize PURE tree-shaking annotations in dist-es5 output", function () {
        var files = this.filesSrc;
        var done = this.async();

        if (!files || files.length === 0) {
            grunt.log.warn("No files matched for PURE annotation canonicalization.");
            done();
            return;
        }

        // The shared helper is an ES module, so load it via dynamic import().
        Promise.all([
            import("../pureAnnotations.mjs"),
            import("../updateDistEsm/sourceMaps.mjs")
        ]).then(function (modules) {
            var canonicalizePureAnnotations = modules[0].canonicalizePureAnnotations;
            var generateSourceMap = modules[1].generateSourceMap;
            var readSourceMap = modules[1].readSourceMap;
            var filesChecked = 0;
            var filesChanged = 0;

            try {
                files.forEach(function (filepath) {
                    if (!grunt.file.exists(filepath)) {
                        return;
                    }

                    // Maps are updated alongside their JavaScript, not processed as inputs.
                    if (filepath.indexOf(".map") !== -1) {
                        return;
                    }

                    filesChecked++;

                    var content = grunt.file.read(filepath);
                    var theString = new MagicString(content);
                    var normalized = canonicalizePureAnnotations(content, theString);

                    if (normalized !== content) {
                        var mapFile = filepath + ".map";
                        var map = generateSourceMap(theString, filepath, readSourceMap(mapFile));
                        grunt.file.write(filepath, normalized);
                        grunt.file.write(mapFile, map);
                        filesChanged++;
                    }
                });
            } catch (err) {
                grunt.log.error("Failed to normalize PURE annotations: " + err);
                done(false);
                return;
            }

            grunt.log.ok("Canonicalized PURE annotations: checked " + filesChecked + " file(s), updated " + filesChanged + " file(s).");
            done();
        }, function (err) {
            grunt.log.error("Failed to load PURE annotation helper: " + err);
            done(false);
        });
    });
};
