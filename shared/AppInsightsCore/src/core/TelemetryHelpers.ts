// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { arrForEach, isFunction, objDefineProps } from "@nevware21/ts-utils";
import { STR_CORE, STR_EMPTY, STR_PRIORITY, STR_PROCESS_TELEMETRY, UNDEFINED_VALUE } from "../constants/InternalConstants";
import { IAppInsightsCore } from "../interfaces/ai/IAppInsightsCore";
import { IDistributedTraceContext, IDistributedTraceInit } from "../interfaces/ai/IDistributedTraceContext";
import { IProcessTelemetryContext, IProcessTelemetryUnloadContext } from "../interfaces/ai/IProcessTelemetryContext";
import { IPlugin, ITelemetryPlugin } from "../interfaces/ai/ITelemetryPlugin";
import { ITelemetryPluginChain } from "../interfaces/ai/ITelemetryPluginChain";
import { ITelemetryUnloadState } from "../interfaces/ai/ITelemetryUnloadState";
import { IUnloadableComponent } from "../interfaces/ai/IUnloadableComponent";
import { IW3cTraceState } from "../interfaces/ai/IW3cTraceState";
import { IOTelSpanContext } from "../interfaces/otel/trace/IOTelSpanContext";
import { createOTelSpanContext } from "../otel/api/trace/spanContext";
import { isOTelTraceState } from "../otel/api/trace/traceState";
import { createW3cTraceState } from "../telemetry/W3cTraceState";
import { generateW3CId } from "../utils/CoreUtils";
import { createElmNodeData } from "../utils/DataCacheHelper";
import { getLocation } from "../utils/EnvUtils";
import { setProtoTypeName } from "../utils/HelperFuncs";
import { isValidSpanId, isValidTraceId } from "../utils/TraceParent";

export interface IPluginState {
    core?: IAppInsightsCore;
    isInitialized?: boolean;
    teardown?: boolean;
    disabled?: boolean;
}

const pluginStateData = createElmNodeData("plugin");

export function _getPluginState(plugin: IPlugin): IPluginState {
    return pluginStateData.get<IPluginState>(plugin, "state", {}, true)
}

/**
 * Initializes the plugins in the current processing chain and connects them in execution order.
 * @param extensions - Plugins registered with this SDK instance.
 * @param processContext - Processing context providing the plugin chain, current configuration and core.
 */
export function initializePlugins(processContext: IProcessTelemetryContext, extensions: IPlugin[]) {

    // Set the next plugin and identified the uninitialized plugins
    let initPlugins: ITelemetryPlugin[] = [];
    let lastPlugin: ITelemetryPlugin = null;
    let proxy: ITelemetryPluginChain = processContext.getNext();
    let pluginState: IPluginState;

    while (proxy) {
        let thePlugin = proxy.getPlugin();
        if (thePlugin) {
            if (lastPlugin && lastPlugin.setNextPlugin && thePlugin.processTelemetry) {
                // Set this plugin as the next for the previous one
                lastPlugin.setNextPlugin(thePlugin);
            }

            pluginState = _getPluginState(thePlugin);

            let isInitialized = !!pluginState.isInitialized;
            if (thePlugin.isInitialized) {
                isInitialized = thePlugin.isInitialized();
            }

            if (!isInitialized) {
                initPlugins.push(thePlugin);
            }

            lastPlugin = thePlugin;
            proxy = proxy.getNext();
        }
    }

    // Now initialize the plugins
    arrForEach(initPlugins, thePlugin => {
        let core = processContext.core();

        thePlugin.initialize(
            processContext.getCfg(),
            core,
            extensions,
            processContext.getNext());

        pluginState = _getPluginState(thePlugin);

        // Only add the core to the state if the plugin didn't set it (doesn't extend from BaseTelemetryPlugin)
        if (!thePlugin[STR_CORE] && !pluginState[STR_CORE]) {
            pluginState[STR_CORE] = core;
        }

        pluginState.isInitialized = true;
        delete pluginState.teardown;
    });
}

/**
 * Sorts plugins in place, placing non-processing plugins first and ordering telemetry processors by increasing priority.
 * @param plugins - Plugin list to reorder.
 * @returns The same array after sorting.
 */
export function sortPlugins<T = IPlugin>(plugins: T[]) {
    // Sort by priority
    return plugins.sort((extA: any, extB: any) => {
        let result = 0;
        if (extB) {
            let bHasProcess = extB[STR_PROCESS_TELEMETRY];
            if (extA[STR_PROCESS_TELEMETRY]) {
                result = bHasProcess ? extA[STR_PRIORITY] - extB[STR_PRIORITY] : 1;
            } else if (bHasProcess) {
                result = -1;
            }
        } else {
            result = extA ? 1 : -1;
        }

        return result;
    });
    // sort complete
}

/**
 * Teardown / Unload helper to perform teardown/unloading operations for the provided components synchronously or asynchronously, this will call any
 * _doTeardown() or _doUnload() functions on the provided components to allow them to finish removal.
 * @param components - The components you want to unload
 * @param unloadCtx - This is the context that should be used during unloading.
 * @param unloadState - The details / state of the unload process, it holds details like whether it should be unloaded synchronously or asynchronously and the reason for the unload.
 * @param asyncCallback - An optional callback that the plugin must call if it returns true to inform the caller that it has completed any async unload/teardown operations.
 * @returns boolean - true if the plugin has or will call asyncCallback, this allows the plugin to perform any asynchronous operations.
 */
export function unloadComponents(components: any | IUnloadableComponent[], unloadCtx?: IProcessTelemetryUnloadContext, unloadState?: ITelemetryUnloadState, asyncCallback?: () => void): void | boolean {
    let idx = 0;

    function _doUnload(): void | boolean {
        while (idx < components.length) {
            let component = components[idx++];
            if (component) {
                let func = component._doUnload || component._doTeardown;
                if (isFunction(func)) {
                    if (func.call(component, unloadCtx, unloadState, _doUnload) === true) {
                        return true;
                    }
                }
            }
        }
    }

    return _doUnload();
}

/**
 * Checks for the trace context getter and setter methods without validating the current identifiers.
 * @param obj - Candidate context.
 * @returns Whether the object implements the distributed trace context accessors.
 */
/*#__NO_SIDE_EFFECTS__*/
export function isDistributedTraceContext(obj: any): obj is IDistributedTraceContext {
    return obj &&
        isFunction(obj.getName) &&
        isFunction(obj.getTraceId) &&
        isFunction(obj.getSpanId) &&
        isFunction(obj.getTraceFlags) &&
        isFunction(obj.setName) &&
        isFunction(obj.setTraceId) &&
        isFunction(obj.setSpanId) &&
        isFunction(obj.setTraceFlags);
}

/**
 * Creates an IDistributedTraceContext instance that ensures a valid traceId is always available.
 * The traceId will be inherited from the parent context if valid, otherwise a new random W3C trace ID is generated.
 *
 * @param parent - An optional parent {@link IDistributedTraceContext} or {@link IOTelSpanContext} to inherit
 * trace context values from. If provided, the traceId and spanId will be copied from the parent if they are valid.
 * When the parent is an {@link IDistributedTraceContext}, it will be set as the parentCtx property to maintain
 * hierarchical relationships and enable parent context updates.
 * When the parent is an {@link IOTelSpanContext}, the parentCtx will be null because OpenTelemetry span contexts
 * are read-only data sources that don't support the same hierarchical management methods as IDistributedTraceContext.
 * The core instance will create a wrapped IDistributedTraceContext instance from the IOTelSpanContext data
 * to enable Application Insights distributed tracing functionality while maintaining OpenTelemetry compatibility.
 *
 * @returns A new IDistributedTraceContext instance with the following behavior:
 * - **traceId**: Always present - either inherited from parent (if valid) or newly generated W3C trace ID
 * - **spanId**: Inherited from parent if valid, otherwise empty string
 * - **traceFlags**: Inherited from parent if available, otherwise undefined
 * - **pageName**: Inherited from parent context or derived from current location, defaults to "_unknown_"
 * - **traceState**: Lazily created W3C trace state, inheriting from parent if available
 *
 * @remarks
 * This function ensures consistent distributed tracing by guaranteeing that every context has a valid traceId,
 * which is essential for the refactored W3C trace state implementation. The spanId may be empty until a
 * specific span is created, which is normal behavior for trace contexts.
 *
 * The distinction between IDistributedTraceContext and IOTelSpanContext parents is important:
 * - IDistributedTraceContext parents enable bidirectional updates and hierarchical management
 * - IOTelSpanContext parents are used only for initial data extraction and OpenTelemetry compatibility
 */
/*#__NO_SIDE_EFFECTS__*/
export function createDistributedTraceContext(parent?: IDistributedTraceContext | IOTelSpanContext | IDistributedTraceInit | undefined | null): IDistributedTraceContext {
    let parentCtx: IDistributedTraceContext = null;
    let initCtx: IDistributedTraceInit | IOTelSpanContext = null;
    let traceId = (parent && isValidTraceId(parent.traceId)) ? parent.traceId : generateW3CId();
    let spanId = (parent && isValidSpanId(parent.spanId)) ? parent.spanId : STR_EMPTY;
    let traceFlags = parent ? parent.traceFlags : UNDEFINED_VALUE;
    let isRemote = parent ? parent.isRemote : false;
    let pageName = STR_EMPTY;
    let traceState: IW3cTraceState = null;

    if (parent) {
        if (isDistributedTraceContext(parent)) {
            parentCtx = parent;
            pageName = parentCtx.getName();
        } else {
            initCtx = parent;
        }
    }

    if (!pageName) {
        pageName = "_unknown_";
        // If we have a location, use that as the page name
        let location = getLocation();
        if (location && location.pathname) {
            pageName = location.pathname + (location.hash || "");
        }
    }

    function _getName(): string {
        return pageName;
    }

    function _setPageNameFn(updateParent: boolean) {
        return function (newValue: string): void {
            if (updateParent) {
                parentCtx && parentCtx.setName(newValue);
            }

            pageName = newValue;
        };
    }

    function _getTraceId(): string {
        return traceId;
    }

    function _setTraceIdFn(updateParent: boolean) {
        return function (newValue: string): void {
            if (updateParent) {
                parentCtx && parentCtx.setTraceId(newValue);
            }

            if (isValidTraceId(newValue)) {
                traceId = newValue
            }
        };
    }

    function _getSpanId(): string {
        return spanId;
    }

    function _setSpanIdFn(updateParent: boolean) {
        return function (newValue: string): void {
            if (updateParent) {
                parentCtx && parentCtx.setSpanId(newValue);
            }

            if (isValidSpanId(newValue)) {
                spanId = newValue
            }
        };
    }

    function _getTraceFlags(): number {
        return traceFlags;
    }

    function _setTraceFlagsFn(updateParent: boolean) {
        return function (newTraceFlags?: number): void {
            if (updateParent) {
                parentCtx && parentCtx.setTraceFlags(newTraceFlags);
            }

            traceFlags = newTraceFlags;
        };
    }

    function _getTraceState(): IW3cTraceState {
        if (!traceState) {
            if (!parentCtx) {
                // The passed in parent was not an IDistributedTraceContext
                if (initCtx) {
                    if (isOTelTraceState(initCtx.traceState)) {
                        // This looks like an IOTelSpanContext, so we have to just use the passed traceState as-is as it doesn't support
                        // the W3cTraceState heirarchy methods
                        traceState = createW3cTraceState(initCtx.traceState.serialize() || STR_EMPTY, parentCtx ? parentCtx.traceState : undefined);
                    } else {
                        // This looks like an IDistributedTraceInit, so we can create a new W3cTraceState
                        traceState = createW3cTraceState(STR_EMPTY, initCtx.traceState || (parentCtx ? parentCtx.traceState : undefined));
                    }
                }
            }

            if (!traceState) {
                traceState = createW3cTraceState(STR_EMPTY, parentCtx ? parentCtx.traceState : undefined);
            }
        }

        return traceState;
    }

    let otelSpanCtx: IOTelSpanContext = null;
    let traceCtx: IDistributedTraceContext = setProtoTypeName({
        getName: _getName,
        setName: _setPageNameFn(true),
        getTraceId: _getTraceId,
        setTraceId: _setTraceIdFn(true),
        getSpanId: _getSpanId,
        setSpanId: _setSpanIdFn(true),
        getTraceFlags: _getTraceFlags,
        setTraceFlags: _setTraceFlagsFn(true),
        traceId,
        spanId,
        traceFlags,
        traceState,
        isRemote,
        pageName,
        getOTelSpanContext: () => {
            if (!otelSpanCtx) {
                // Lazily create the OTel Span Context
                otelSpanCtx = createOTelSpanContext(traceCtx);
            }

            return otelSpanCtx;
        }
    }, "DistributedTraceContext");

    return objDefineProps<IDistributedTraceContext>(traceCtx, {
        pageName: {
            g: _getName,
            s: _setPageNameFn(false)
        },
        traceId: {
            g: _getTraceId,
            s: _setTraceIdFn(false)
        },
        spanId: {
            g: _getSpanId,
            s: _setSpanIdFn(false)
        },
        traceFlags: {
            g: _getTraceFlags,
            s: _setTraceFlagsFn(false)
        },
        isRemote: {
            v: isRemote,
            w: false

        },
        traceState: {
            g: _getTraceState
        },
        parentCtx: {
            g: () => parentCtx
        },
        _parent: {
            g: () => {
                let result: any;
                if (parentCtx) {
                    result = {
                        t: "traceCtx",
                        v: parentCtx
                    };
                } else if(initCtx) {
                    result = {
                        t: "initCtx",
                        v: initCtx
                    };
                }
                return result;
            }
        }
    });
}
