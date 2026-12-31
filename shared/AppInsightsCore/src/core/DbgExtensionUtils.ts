// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { getInst } from "@nevware21/ts-utils";
import { STR_EVENTS_DISCARDED, STR_EVENTS_SEND_REQUEST, STR_EVENTS_SENT, STR_PERF_EVENT } from "../constants/InternalConstants";
import { IConfiguration } from "../interfaces/ai/IConfiguration";
import { IDbgExtension } from "../interfaces/ai/IDbgExtension";
import { INotificationListener } from "../interfaces/ai/INotificationListener";

const listenerFuncs = [ STR_EVENTS_SENT, STR_EVENTS_DISCARDED, STR_EVENTS_SEND_REQUEST, STR_PERF_EVENT ];

let _aiNamespace: any = null;
let _debugListener: INotificationListener;

function _listenerProxyFunc(name: string, config: IConfiguration) {
    return function() {
        let args = arguments;
        let dbgExt = getDebugExt(config);
        if (dbgExt) {
            let listener = dbgExt.listener;
            if (listener && listener[name]) {
                listener[name].apply(listener, args);
            }
        }
    }
}

function _getExtensionNamespace() {
    // Cache the lookup of the global namespace object
    let target = getInst("Microsoft");
    if (target) {
        _aiNamespace = target["ApplicationInsights"];
    }

    return _aiNamespace;
}

/**
 * Looks up the browser debugging extension registered with the SDK.
 * @param config - Settings controlling discovery of the extension.
 * @returns The extension when available, otherwise no extension.
 */
export function getDebugExt(config: IConfiguration): IDbgExtension {
    let ns = _aiNamespace;
    if (!ns && config.disableDbgExt !== true) {
        ns = _aiNamespace || _getExtensionNamespace();
    }

    return ns ? ns["ChromeDbgExt"] : null;
}

/**
 * Obtains the shared listener that proxies SDK notifications to the debug extension.
 * @param config - Settings consulted when forwarding notifications.
 * @returns A listener suitable for registration with the notification manager.
 */
export function getDebugListener(config: IConfiguration): INotificationListener {
    if (!_debugListener) {
        _debugListener = {};
        for (let lp = 0; lp < listenerFuncs.length; lp++) {
            _debugListener[listenerFuncs[lp]] = _listenerProxyFunc(listenerFuncs[lp], config);
        }
    }

    return _debugListener;
}
