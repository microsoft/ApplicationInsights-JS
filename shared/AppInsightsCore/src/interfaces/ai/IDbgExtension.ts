// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { INotificationListener } from "./INotificationListener";

/** Optional debugging integration for observing SDK events and diagnostic messages. */
export interface IDbgExtension {
    /** Returns whether the debug extension is currently enabled. */
    isEnabled: () => boolean;
    /** Enables the extension to receive SDK debug notifications. */
    enable: () => void;
    /** Stops the extension from processing SDK debug notifications. */
    disable: () => void;
    /** Listener through which the SDK delivers notifications to the extension. */
    listener: INotificationListener,
    /**
     * Forwards a named SDK event and its payload to the debugging integration.
     * @param name - Name that identifies this entry in the debug view.
     * @param data - Details to display with the entry.
     */
    sendEvt?: (name: string, data: any) => void;
    /**
     * Receives a named debug message and its associated data.
     * @param name - Name that identifies this entry in the debug view.
     * @param data - Details to display with the entry.
     */
    debugMsg?: (name: string, data: any) => void;
    /**
     * Receives a diagnostic log entry and its details.
     * @param name - Name that identifies this entry in the debug view.
     * @param data - Details to display with the entry.
     */
    diagLog?: (name: string, data: any) => void;
}