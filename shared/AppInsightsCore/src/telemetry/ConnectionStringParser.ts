// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { arrReduce, objKeys, strEndsWith } from "@nevware21/ts-utils";
import { DEFAULT_BREEZE_ENDPOINT } from "../constants/Constants";
import { ConnectionString, ConnectionStringKey } from "../interfaces/ai/ConnectionString";

const _FIELDS_SEPARATOR = ";";
const _FIELD_KEY_VALUE_SEPARATOR = "=";

/**
 * Parses semicolon-separated `key=value` pairs and normalizes field names to lowercase.
 * An explicit ingestion endpoint takes precedence over one derived from `EndpointSuffix` and `Location`.
 * @param connectionString - Application Insights connection string to parse.
 * @returns Parsed fields with a resolved ingestion endpoint, or an empty object when no valid pairs are present.
 * @example
 * ```ts
 * import { parseConnectionString } from "@microsoft/applicationinsights-core-js";
 *
 * const settings = parseConnectionString("EndpointSuffix=example.org;Location=west");
 * // settings.ingestionendpoint is "https://west.dc.example.org"
 * ```
 */
export function parseConnectionString(connectionString?: string): ConnectionString {
    if (!connectionString) {
        return {};
    }

    const kvPairs = connectionString.split(_FIELDS_SEPARATOR);

    const result: ConnectionString = arrReduce(kvPairs, (fields: ConnectionString, kv: string) => {
        const kvParts = kv.split(_FIELD_KEY_VALUE_SEPARATOR);

        if (kvParts.length === 2) { // only save fields with valid formats
            const key = kvParts[0].toLowerCase() as ConnectionStringKey;
            const value = kvParts[1];
            fields[key] = value as string;
        }
        return fields;
    }, {});

    if (objKeys(result).length > 0) {
        // this is a valid connection string, so parse the results

        if (result.endpointsuffix) {
            // apply the default endpoints
            const locationPrefix = result.location ? result.location + "." : "";
            result.ingestionendpoint = result.ingestionendpoint || ("https://" + locationPrefix + "dc." + result.endpointsuffix);
        }

        // apply user override endpoint or the default endpoints
        result.ingestionendpoint = result.ingestionendpoint || DEFAULT_BREEZE_ENDPOINT;
        
        if (strEndsWith(result.ingestionendpoint, "/")) {
            result.ingestionendpoint = result.ingestionendpoint.slice(0,-1);
        }
    }

    return result;
}

/** Compatibility object exposing `parseConnectionString` through its `parse` method. */
export const ConnectionStringParser = {
    parse: parseConnectionString
};
