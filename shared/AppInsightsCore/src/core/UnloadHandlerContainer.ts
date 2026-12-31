// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { arrForEach, dumpObj } from "@nevware21/ts-utils";
import { _throwInternal } from "../diagnostics/DiagnosticLogger";
import { _eInternalMessageId, eLoggingSeverity } from "../enums/ai/LoggingEnums";
import { IProcessTelemetryUnloadContext } from "../interfaces/ai/IProcessTelemetryContext";
import { ITelemetryUnloadState } from "../interfaces/ai/ITelemetryUnloadState";

/**
 * Cleanup callback invoked with the current pipeline context and the reason for unloading.
 * @param itemCtx - Current unload pipeline context.
 * @param unloadState - Reason for unloading and whether asynchronous work is allowed.
 */
export type UnloadHandler = (itemCtx: IProcessTelemetryUnloadContext, unloadState: ITelemetryUnloadState) => void;

/** Groups unload callbacks for a plugin or SDK component. */
export interface IUnloadHandlerContainer {
    /**
     * Registers a callback to run the next time this container is drained.
     * @param handler - Cleanup callback for the owning component.
     */
    add: (handler: UnloadHandler) => void;
    /**
     * Invokes registered callbacks in order and clears the list. A failing handler is logged without skipping later handlers.
     * @param itemCtx - Unload context providing pipeline state and diagnostics.
     * @param unloadState - Reason and execution mode for the unload operation.
     */
    run: (itemCtx: IProcessTelemetryUnloadContext, unloadState: ITelemetryUnloadState) => void
}

/**
 * Creates a registry for one-shot unload callbacks.
 * @returns An empty container that can be reused after its handlers run.
 */
/*#__NO_SIDE_EFFECTS__*/
export function createUnloadHandlerContainer(): IUnloadHandlerContainer {
    let handlers: UnloadHandler[] = [];

    function _addHandler(handler: UnloadHandler) {
        if (handler) {
            handlers.push(handler);
        }
    }

    function _runHandlers(unloadCtx: IProcessTelemetryUnloadContext, unloadState: ITelemetryUnloadState) {
        arrForEach(handlers, (handler) => {
            try {
                handler(unloadCtx, unloadState);
            } catch (e) {
                _throwInternal(
                    unloadCtx.diagLog(),
                    eLoggingSeverity.WARNING,
                    _eInternalMessageId.PluginException,
                    "Unexpected error calling unload handler - " + dumpObj(e));
            }
        });
        handlers = [];
    }

    return {
        add: _addHandler,
        run: _runHandlers
    }
}
