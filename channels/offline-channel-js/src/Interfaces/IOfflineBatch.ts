// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import {
    IOfflineListener, IPayloadData, IProcessTelemetryUnloadContext, ITelemetryUnloadState, IXHROverride, createEnumStyle
} from "@microsoft/applicationinsights-core-js";
import { IPromise } from "@nevware21/ts-async";

// NOTE: Most interfaces here should be moved to core eventually.
// TODO: move interfaces to core
//TODO: add doc

/** Settings used by a polling connectivity detector. */
export interface IOfflineDetectorCfg {
    /** Whether the detector should stop polling automatically when connectivity returns. */
    autoStop: boolean; //default trues
    /** Delay between successive connectivity checks. */
    pollingInterval: number; //default 5min
    /** URL requested to determine whether the network is reachable. */
    pollingUrl: string;
}

/** Controls connectivity probes and exposes the resulting online state. */
export interface IOfflineDetector {
    /** Starts connectivity checks and reports whether polling started. */
    startPolling(): boolean;
    /** Stops connectivity checks and reports whether polling stopped. */
    stopPolling(): boolean;
    /** Returns the listener used to observe changes in connectivity. */
    getOfflineListener(): IOfflineListener;
}


/**
 * Factory signature for creating a connectivity detector with optional polling settings.
 * @param cfg - Optional connectivity detection settings.
 */
export declare type createDefaultOfflineDetector = (cfg?: IOfflineDetectorCfg) => IOfflineDetector;
    
/**
 * Factory signature for creating a detector that does not perform connectivity probes.
 * @param cfg - Optional connectivity detection settings.
 */
export declare type createNoopOfflineDetector = (cfg?: IOfflineDetectorCfg) => IOfflineDetector;
    

/** Storage mechanisms available to an offline batch handler. */
export const enum eStorageType {
    Unknown = 0,
    LocalStorage = 1,
    SessionStorage = 2,
    IndexDb = 3
}

/** Storage mechanisms available to an offline batch handler. */
export const StorageType = (/* @__PURE__ */ createEnumStyle<typeof eStorageType>({
    Unknown: eStorageType.Unknown,
    LocalStorage: eStorageType.LocalStorage,
    SessionStorage: eStorageType.SessionStorage,
    IndexDb: eStorageType.IndexDb
}));
/** A numeric code from `eStorageType` or its equivalent number supplied by a JavaScript caller. */
export type StorageType = number | eStorageType;
 
/** Possible outcomes of sending a stored batch, including retry and permanent discard. */
export const enum eBatchSendStatus {
    Complete = 1,
    Retry = 2,
    Drop = 3,
    Failure = 4
}
/** Possible outcomes of sending a stored batch, including retry and permanent discard. */
export const BatchSendStatus = (/* @__PURE__ */ createEnumStyle<typeof eBatchSendStatus>({
    Complete: eBatchSendStatus.Complete,
    Retry: eBatchSendStatus.Retry,
    Drop: eBatchSendStatus.Drop,
    Failure: eBatchSendStatus.Failure
}));
/** A numeric code from `eBatchSendStatus` or its equivalent number supplied by a JavaScript caller. */
export type BatchSendStatus = number | eBatchSendStatus;
 

/** Result codes returned when an offline provider attempts to store a batch. */
export const enum eBatchStoreStatus {
    Success = 1,
    Failure = 2
}
/** Result codes returned when an offline provider attempts to store a batch. */
export const BatchStoreStatus = (/* @__PURE__ */ createEnumStyle<typeof eBatchStoreStatus>({
    Success: eBatchStoreStatus.Success,
    Failure: eBatchStoreStatus.Failure
}));
/** A numeric code from `eBatchStoreStatus` or its equivalent number supplied by a JavaScript caller. */
export type BatchStoreStatus = number | eBatchStoreStatus;
 
/** Storage, retry and connectivity options for offline batches. */
export interface IOfflineBatchHandlerCfg {
    /** Upper limit on the size of a batch prepared for storage. */
    batchMaxSize?: number; // default 10000
    /** Storage mechanism used to keep batches between send attempts. */
    storageType?: eStorageType; // default local storage
    /** Detector that reports when the channel can resume sending stored data. */
    offineDetector?: IOfflineDetector; // default no-op detector
    /** Whether the provider should automatically clean up old batches. */
    autoClean?: Boolean;
    /** Maximum number of retries allowed for a failed batch. */
    maxRetryCnt?: number; // Max count for retry default 5
 }
 
/** Outcome of attempting to transmit a stored batch. */
export interface IOfflineBatchResponse {
     /** Indicates whether the batch completed, should be retried, was dropped or failed to process. */
     state: eBatchSendStatus,
     /** Batch being processed or error information if the operation failed. */
     data?: any;
 }
 
/** Outcome of attempting to persist an offline batch. */
export interface IOfflineBatchStoreResponse {
     // Identifies if the batch was stored successfully or not
    /** Indicates whether the provider stored the batch successfully. */
    state: eBatchStoreStatus;
    /** Item associated with the storage attempt, when available. */
    item?: any;
 }
 
/** Result of clearing persisted offline batches. */
export interface IOfflineBatchCleanResponse {
 /** Number of stored batches removed by the cleanup operation. */
 batchCnt: number;
}

 
/**
 * Receives the result of an offline transmission attempt, including its send status.
 * @param response - Status and data from the attempted send.
 */
export declare type OfflineBatchSendCallback = (response: IOfflineBatchResponse) => void;

/**
 * Receives the result of persisting a batch for later delivery.
 * @param response - Storage status and associated item.
 */
export declare type OfflineBatchStoreCallback = (response: IOfflineBatchStoreResponse) => void;

/**
 * Receives the result of an offline transmission attempt, including its send status.
 * @param response - Status and data from the attempted send.
 */
export declare type OfflineBatchCallback = (response: IOfflineBatchResponse) => void;


/** Stores serialized batches while offline and retrieves them for transmission when connectivity returns. */
export interface IOfflineBatchHandler {
    /**
     * Persists a serialized request for a later send attempt.
     * @param batch - Payload, destination and headers to retain.
     * @param cb - Receives the storage result.
     * @param sync - Requests synchronous storage where supported, for example during unload.
     * @returns The storage result, a promise for it, or `undefined` when no operation starts.
     */
    storeBatch(batch: IPayloadData, cb?: OfflineBatchStoreCallback, sync?: boolean): undefined | IOfflineBatchStoreResponse | IPromise<IOfflineBatchStoreResponse>;
    /**
     * Attempts to send the next stored batch and applies the configured retry policy on failure.
     * @param cb - Receives the send status and associated data.
     * @param sync - Requests synchronous processing where supported.
     * @param xhrOverride - Transport used to post the stored payload.
     * @param cnt - Reserved batch count. The current implementation requests one batch at a time.
     * @returns The send result, a promise for it, or `undefined` when no operation starts.
     */
    sendNextBatch(cb?: OfflineBatchCallback, sync?: boolean, xhrOverride?: IXHROverride, cnt?: number): undefined | IOfflineBatchResponse | IPromise<IOfflineBatchResponse>;
    /**
     * Checks for a pending batch without removing it from storage.
     * @param callback - Receives whether a batch is available.
     * @returns The availability flag, a promise for it, or `undefined` if the check cannot run.
     */
    hasStoredBatch(callback?: (hasBatches: boolean) => void): undefined | boolean | IPromise<boolean>;
    /**
     * Clears stored batches, including those that have not been transmitted.
     * @param cb - Receives the number of removed batches when cleanup completes.
     * @returns The cleanup result, a promise for it, or `undefined` if no result is available.
     */
    cleanStorage(cb?:(res: IOfflineBatchCleanResponse) => void ): undefined | IOfflineBatchCleanResponse | IPromise<IOfflineBatchCleanResponse>;
    /**
     * Releases the handler's storage providers and clears its references to the pipeline.
     * @param unloadCtx - Pipeline context for this unload operation.
     * @param unloadState - Reason and execution mode for unloading.
     */
    teardown(unloadCtx?: IProcessTelemetryUnloadContext, unloadState?: ITelemetryUnloadState): void
}

//export declare type createOfflineBatchHandler = (storageType: eStorageType, cfg?: IOfflineBatchHandlerCfg) => IOfflineBatchHandler;
