// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { arrAppend, arrForEach, dumpObj } from "@nevware21/ts-utils";
import { _throwInternal } from "../diagnostics/DiagnosticLogger";
import { _eInternalMessageId, eLoggingSeverity } from "../enums/ai/LoggingEnums";
import { IDiagnosticLogger } from "../interfaces/ai/IDiagnosticLogger";
import { ILegacyUnloadHook, IUnloadHook } from "../interfaces/ai/IUnloadHook";

let _maxHooks: number | undefined;
let _hookAddMonitor: ((state: string, hooks: Array<ILegacyUnloadHook | IUnloadHook>) => void) | undefined;

/**
 * Interface which identifiesAdd this hook so that it is automatically removed during unloading
 * @param hooks - The single hook or an array of IInstrumentHook objects
 */
export interface IUnloadHookContainer {
    /**
     * Registers one or more removal hooks for cleanup when the owner unloads.
     * @param hooks - Single hook, array or iterator of hooks, including legacy removal handles.
     */
    add: (hooks: IUnloadHook | IUnloadHook[] | Iterator<IUnloadHook> | ILegacyUnloadHook | ILegacyUnloadHook[] | Iterator<ILegacyUnloadHook>) => void;
    /**
     * Runs the registered removal hooks and empties the container.
     * @param logger - Receives diagnostics if a removal hook fails.
     */
    run: (logger?: IDiagnosticLogger) => void;
}

/**
 * Test hook for setting the maximum number of unload hooks and calling a monitor function when the hooks are added or removed
 * This allows for automatic test failure when the maximum number of unload hooks is exceeded
 * @param maxHooks - The maximum number of unload hooks
 * @param addMonitor - The monitor function to call when hooks are added or removed
 */
export function _testHookMaxUnloadHooksCb(maxHooks?: number, addMonitor?: (state: string, hooks: Array<ILegacyUnloadHook | IUnloadHook>) => void) {
    _maxHooks = maxHooks;
    _hookAddMonitor = addMonitor;
}

function _checkMaxHooks(name: string, hooks: Array<ILegacyUnloadHook | IUnloadHook>) {
    if (_maxHooks && hooks.length > _maxHooks) {
        _hookAddMonitor ? _hookAddMonitor(name, hooks) : _throwInternal(null, eLoggingSeverity.CRITICAL, _eInternalMessageId.MaxUnloadHookExceeded, "Max unload hooks exceeded. An excessive number of unload hooks has been detected.");
    }
}


/**
 * Create a IUnloadHookContainer which can be used to remember unload hook functions to be executed during the component unloading
 * process.
 * @returns A new IUnloadHookContainer instance
 */
export function createUnloadHookContainer(): IUnloadHookContainer {
    let _hooks: Array<ILegacyUnloadHook | IUnloadHook> = [];

    function _doUnload(logger: IDiagnosticLogger) {
        let oldHooks = _hooks;
        _hooks = [];

        // Remove all registered unload hooks
        arrForEach(oldHooks, (fn) => {
            // allow either rm or remove callback function
            try{
                ((fn as IUnloadHook).rm || (fn as ILegacyUnloadHook).remove).call(fn);
            } catch (e) {
                _throwInternal(logger, eLoggingSeverity.WARNING, _eInternalMessageId.PluginException, "Unloading:" + dumpObj(e));
            }
        });

        if (_maxHooks) {
            _checkMaxHooks("doUnload", oldHooks);
        }
    }

    function _addHook(hooks: IUnloadHook | IUnloadHook[] | Iterator<IUnloadHook> | ILegacyUnloadHook | ILegacyUnloadHook[] | Iterator<ILegacyUnloadHook>) {
        if (hooks) {
            arrAppend(_hooks, hooks);
            if (_maxHooks) {
                _checkMaxHooks("Add", _hooks);
            }
        }
    }

    return {
        run: _doUnload,
        add: _addHook
    };
}
