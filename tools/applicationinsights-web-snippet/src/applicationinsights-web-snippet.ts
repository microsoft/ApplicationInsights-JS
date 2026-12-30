// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.
import { ISnippetConfig, SdkLoaderConfig } from "./type";
import { _ensureBoolean, _ensureNumber, _escapeUnsupportedChars, _getSourceMap } from "./common/utils";

export { ISnippetConfig, SdkLoaderConfig } from "./type";

const originSnippet = "##replaceOriginSnippet##";
/** Loader source template for instrumentation-key initialization. Prefer `webSnippetCs` for new integrations. */
export const webSnippet = "##replaceIKeySnippet##";
/** Loader source template for connection-string initialization. Use `getSdkLoaderScript` to populate settings programmatically. */
export const webSnippetCs = "##replaceConnStringSnippet##";

/**
 * Reads the loader version embedded in the packaged snippet.
 * @returns The snippet version string or an empty string if the version marker is absent.
 */
export function webSnippetVersion() {
    let parse = /sv:\"([^\"]+)\"/.exec(webSnippet);
    if (parse) {
        return parse[1];
    }

    return "";
}

/**
 * Builds the JavaScript source for the browser SDK loader without executing it.
 * @param config - Loader settings. Supply a connection string or an instrumentation key. A key takes precedence if both are set.
 * @returns Script contents without surrounding HTML script tags.
 * @since 1.1.0
 * @example
 * ```ts
 * import { getSdkLoaderScript } from "@microsoft/applicationinsights-web-snippet";
 *
 * const source = getSdkLoaderScript({ connectionString: "YOUR_CONNECTION_STRING", sri: true });
 * ```
 */
export function getSdkLoaderScript(config: SdkLoaderConfig): string {
    let snippetConfig: ISnippetConfig = {
        src: _escapeUnsupportedChars(config.src? config.src : "https://js.monitor.azure.com/scripts/b/ai.3.gbl.min.js"),
        crossOrigin: _escapeUnsupportedChars(config.crossOrigin ? config.crossOrigin : "anonymous"),
        cfg: {},
        name: _escapeUnsupportedChars(config.name ? config.name : "appInsights"),
        ld: _ensureNumber(config.ld),
        useXhr: _ensureBoolean(config.useXhr),
        cr: _ensureBoolean(config.cr),
        dle: _ensureBoolean(config.dle),
        sri: _ensureBoolean(config.sri)
    };

    if (config.instrumentationKey) {
        snippetConfig.cfg.instrumentationKey = _escapeUnsupportedChars(config.instrumentationKey);
    } else if (config.connectionString) {
        snippetConfig.cfg.connectionString = _escapeUnsupportedChars(config.connectionString);
    }

    let sourceMap = _getSourceMap(originSnippet);
    let sourcemapComment = sourceMap[0];
    let cleanedSnippet = sourceMap[1];
   
    let configString: string = JSON.stringify(snippetConfig);
    let result = "!(function (cfg){" + cleanedSnippet + "})(\n" + configString + "\n);";
    
    // Append sourcemap comment at the end if it exists
    if (sourcemapComment) {
        result += "\n" + sourcemapComment;
    }
    return result;
}
