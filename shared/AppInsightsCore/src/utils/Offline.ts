// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { arrForEach, arrIndexOf, getDocument, getNavigator, getWindow, isNullOrUndefined, isUndefined } from "@nevware21/ts-utils";
import { IUnloadHook } from "../interfaces/ai/IUnloadHook";
import { eventOff, eventOn, mergeEvtNamespace } from "../internal/EventHelpers";
import { createUniqueNamespace } from "./DataCacheHelper";

/**
 * this is the callback that will be called when the network status changes
 * @param onlineState - this is the current network running state
 */
export type OfflineCallback = (onlineState: IOfflineState) => void;

/**
 * This is the enum for the different network states current ai is experiencing
 */
export const enum eOfflineValue {
    Unknown = 0,
    Online = 1,
    Offline = 2
}
/**
 * This is the interface for the Offline state
 * runtime state is retrieved from the browser state
 * user state is set by the user
*/
export interface IOfflineState {
    /** Effective connectivity. Either input reporting offline makes this `false`. */
    readonly isOnline: boolean;
    /** Runtime state reported by the browser's network APIs. */
    readonly rState: eOfflineValue; // runtime state
    /** Application state supplied through `setOnlineState`. */
    readonly uState: eOfflineValue; // user state
}

/** Combines browser connectivity and application state and notifies listeners when effective connectivity changes. */
export interface IOfflineListener {
    /** Returns `false` when either the browser or the application reports that it is offline. */
    isOnline: () => boolean;
    /** Returns whether the listener attached browser connectivity event handlers. */
    isListening: () => boolean;
    /** Detaches the browser's online and offline event handlers. */
    unload: () => void;
    /**
     * Subscribes to changes in the effective online state.
     * @param callback - Receives the resolved state and both contributing states.
     * @returns A hook whose `rm()` method removes the subscription.
     */
    addListener: (callback: OfflineCallback) => IUnloadHook;
    /**
     * Updates the application state without overriding a browser-reported outage.
     * @param uState - Application connectivity state. Use `Unknown` to defer to the browser.
     */
    setOnlineState : (uState: eOfflineValue) => void;
}

function _disableEvents(target: any, evtNamespace: string | string[]) {
    eventOff(target, null, null, evtNamespace);
}

/**
 * Create a new OfflineListener instance to monitor browser online / offline events
 * @param parentEvtNamespace - The parent event namespace to append to any specific events for this instance
 */
export function createOfflineListener(parentEvtNamespace?: string | string[]): IOfflineListener {
    let _document = getDocument();
    var _navigator = getNavigator();        // Gets the window.navigator or workerNavigator depending on the global
    let _isListening: boolean = false;
    let listenerList: OfflineCallback[] = [];

    // Set the initial state
    // rState is changed by the browser, both via events and when we check the navigator.onLine property
    let rState: eOfflineValue = eOfflineValue.Online;
    if (_navigator && !isNullOrUndefined(_navigator.onLine) && !_navigator.onLine) { // navigator.onLine is undefined in react-native
        rState = eOfflineValue.Offline;
    }

    // ustate is changed by the user calling setOnlineState
    let uState: eOfflineValue = eOfflineValue.Unknown;
    // current state would be updated each time rState or uState is changed
    // it is a resolved value of rState and uState
    let _currentState: boolean = calCurrentState();

    let _evtNamespace = mergeEvtNamespace(createUniqueNamespace("OfflineListener"), parentEvtNamespace);

    try {
        if (_enableEvents(getWindow())) {
            _isListening = true;
        }
        
        if (_document) {
            // Also attach to the document.body or document
            let target:any = _document.body || _document;

            if (target.ononline) {
                if (_enableEvents(target)) {
                    _isListening = true;
                }
            }
        }
    } catch (e) {
        // this makes react-native less angry
        _isListening = false;
    }

    function _enableEvents(target: any): boolean {
        let enabled = false;
        if (target) {
            enabled = eventOn(target, "online", _setOnline, _evtNamespace);
            if (enabled) {
                eventOn(target, "offline", _setOffline, _evtNamespace);
            }
        }
        return enabled;
    }

    function _isOnline(){
        return _currentState;
    }

    function calCurrentState(){
        if (uState === eOfflineValue.Offline || rState === eOfflineValue.Offline){
            return false;
        }
        return true; // if both unknown, then we assume the network is good
    }

    function listnerNoticeCheck(){
        // we were offline and are now online or we were online and now offline
        let newState = calCurrentState();
        if (_currentState !== newState) {
            _currentState = newState; // use the resolved state to update
            // send all the callbacks with the current state
            arrForEach(listenerList, (callback: OfflineCallback) => {
                let offlineState: IOfflineState = {
                    isOnline: _currentState,
                    rState: rState,
                    uState: uState
                };
                try {
                    callback(offlineState);
                } catch (e) {
                    // Do nothing, just making sure we run all of the callbacks
                }
            });
        }
    }

    function setOnlineState (newState: eOfflineValue){
        uState = newState;
        listnerNoticeCheck();
    }

    function _setOnline() {
        rState = eOfflineValue.Online;
        listnerNoticeCheck();
    }

    function _setOffline() {
        rState = eOfflineValue.Offline;
        listnerNoticeCheck();
    }

    function _unload() {
        let win = getWindow();
        if (win && _isListening) {
            _disableEvents(win, _evtNamespace);

            if (_document) {
                // Also attach to the document.body or document
                let target:any = _document.body || _document;
                if (!isUndefined(target.ononline)) {
                    _disableEvents(target, _evtNamespace);
                }
            }
            _isListening = false;
        }
    }

    function addListener(callback: OfflineCallback) {
        listenerList.push(callback);
        // Define rm as an instance of IUnloadHook
        return {
            rm: () => {
                let index = arrIndexOf(listenerList, callback);
                if (index > -1){
                    return listenerList.splice(index, 1);
                } else {
                    return;
                }
            }
        };
    }

    return {
        isOnline: _isOnline,
        isListening: () => _isListening,
        unload: _unload,
        addListener: addListener,
        setOnlineState : setOnlineState
    };
}
