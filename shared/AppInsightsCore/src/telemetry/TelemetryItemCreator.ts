// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { isNullOrUndefined, objForEachKey, throwError } from "@nevware21/ts-utils";
import { strIkey, strNotSpecified } from "../constants/Constants";
import { IDiagnosticLogger } from "../interfaces/ai/IDiagnosticLogger";
import { ITelemetryItem } from "../interfaces/ai/ITelemetryItem";
import { toISOString } from "../utils/HelperFuncs";
import { dataSanitizeString } from "./ai/Common/DataSanitizer";

/**
 * Wraps domain data in a timestamped item for the telemetry pipeline.
 * @param item - Base data to retain by reference. Its `iKey`, if set, is moved to the resulting item.
 * @param baseType - Schema name for the base data, such as `EventData`.
 * @param envelopeName - Name to use for the telemetry envelope.
 * @param logger - Diagnostic logger used while preparing the item.
 * @param customProperties - Additional dimensions to copy to the item's `data` field.
 * @param systemProperties - Context extensions to assign to the item.
 * @returns The prepared item. The caller must submit it to the core.
 * @throws If the item or base type is missing.
 */

export function createTelemetryItem<T>(item: T,
    baseType: string,
    envelopeName: string,
    logger: IDiagnosticLogger,
    customProperties?: { [key: string]: any },
    systemProperties?: { [key: string]: any }): ITelemetryItem {

    envelopeName = dataSanitizeString(logger, envelopeName) || strNotSpecified;

    if (isNullOrUndefined(item) ||
        isNullOrUndefined(baseType) ||
        isNullOrUndefined(envelopeName)) {
        throwError("Input doesn't contain all required fields");
    }
    
    let iKey = "";
    if ((item as any)[strIkey]) {
        iKey = (item as any)[strIkey];
        delete (item as any)[strIkey];
    }

    const telemetryItem: ITelemetryItem = {
        name: envelopeName,
        time: toISOString(new Date()),
        iKey: iKey, // this will be set in TelemetryContext
        ext: systemProperties ? systemProperties : {}, // part A
        tags: [],
        data: {
        },
        baseType,
        baseData: item // Part B
    };

    // Part C
    if (!isNullOrUndefined(customProperties)) {
        objForEachKey(customProperties, (prop, value) => {
            telemetryItem.data[prop] = value;
        });
    }

    return telemetryItem;
}

/** Compatibility entry point for constructing a telemetry item from its base data and context. */
export class TelemetryItemCreator {
    /**
     * Wraps domain data and optional context in a timestamped item without submitting it to the core.
     */

    public static create = createTelemetryItem;
}
