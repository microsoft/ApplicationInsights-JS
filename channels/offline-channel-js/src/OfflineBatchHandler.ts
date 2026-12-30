// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import dynamicProto from "@microsoft/dynamicproto-js";
import {
    IDiagnosticLogger, IPayloadData, IProcessTelemetryContext, IProcessTelemetryUnloadContext, ITelemetryUnloadState, IUnloadHookContainer,
    IXHROverride, isNullOrUndefined, isObject
} from "@microsoft/applicationinsights-core-js";
import { AwaitResponse, IPromise, createPromise, doAwaitResponse } from "@nevware21/ts-async";
import {
    IOfflineBatchCleanResponse, IOfflineBatchHandler, IOfflineBatchResponse, IOfflineBatchStoreResponse, OfflineBatchCallback,
    OfflineBatchStoreCallback, eBatchSendStatus, eBatchStoreStatus
} from "./Interfaces/IOfflineBatch";
import { ILocalStorageProviderContext, IOfflineProvider, IStorageTelemetryItem, eStorageProviders } from "./Interfaces/IOfflineProvider";
import { IndexedDbProvider } from "./Providers/IndexDbProvider";
import { WebStorageProvider } from "./Providers/WebStorageProvider";

const MaxStorageProviderConfig = 2;
const NoProviderErrMsg = "No provider is available";

/** Coordinates offline storage, retry decisions and transmission through the selected provider. */
export class OfflineBatchHandler implements IOfflineBatchHandler {
    /**
     * Creates a batch handler. Initialize it with a storage provider before use.
     * @param logger - Receives storage and transmission diagnostics.
     * @param unloadHookContainer - Collects hooks that should be removed on unload.
     */
    constructor(logger?: IDiagnosticLogger, unloadHookContainer?: IUnloadHookContainer) {
        dynamicProto(OfflineBatchHandler, this, (_self) => {
            let _isInitialized: boolean;
            let _logger: IDiagnosticLogger;
            let _provider: IOfflineProvider;
            let _unloadProvider: IOfflineProvider;
            let _itemCtx: IProcessTelemetryContext;
            let _maxRetryCnt: number;
            let _retryCodes: number[];

            _initDefaults();

            _self.initialize = (providerContext: ILocalStorageProviderContext) => {
                // TODO: handle provider change
                try {
                    if (!_isInitialized) {
                        _logger = logger || providerContext.itemCtx.diagLog();
                        _itemCtx = providerContext.itemCtx;
                        _provider = _initProvider(providerContext);
                        let storeCfg = providerContext.storageConfig || {};
                        let retry = storeCfg.maxRetry;
                        _maxRetryCnt = !isNullOrUndefined(retry)? retry : 2;
                        _retryCodes = (storeCfg.senderCfg || {}).retryCodes;
                        if (_provider) {
                            _isInitialized = true;
                        }
                    }
                   
                } catch(e) {
                    _isInitialized = false;
                    
                }
                return _isInitialized;
                
            }

            _self["_getDbgPlgTargets"] = () => {
                return [_provider, _isInitialized, _unloadProvider];
            };
            

            _self.storeBatch = (batch: IPayloadData, cb?: OfflineBatchStoreCallback, sync?: boolean) => {
                
                let provider = _provider;
                if(!!sync) {
                    provider = _unloadProvider;
                }
                return createPromise((resolve, reject) => {
                    if (!provider) {
                        reject(new Error(NoProviderErrMsg));
                        return;
                    }
                    let evt = _getOfflineEvt(batch);
                    return doAwaitResponse(provider.addEvent(evt.id, evt, _itemCtx), (response: AwaitResponse<IStorageTelemetryItem>) => {
                        try {
                            let evt = response.value || response.reason || [];
                            let state = eBatchStoreStatus.Failure;
                            if (!response.rejected) {
                                state = eBatchStoreStatus.Success;
                            }
                            let res = {state: state, item: evt};
                            try {
                                cb && cb(res);
                            } catch(e) {
                                // eslint-disable-next-line no-empty
                            }
                            resolve(res);
                        } catch(e) {
                            reject(e);
                        }
                    });
                });

            }

            _self.sendNextBatch = (cb?: OfflineBatchCallback, sync?: boolean, xhrOverride?: IXHROverride, cnt: number = 1) => {
                return createPromise((resolve, reject) => {
                    if (!_provider && !_unloadProvider) {
                        reject(new Error(NoProviderErrMsg));
                        return;
                    }
                    function storeResolve(result) {
                        try {
                            cb && cb(result);
                        } catch (e) {
                            // eslint-disable-next-line no-empty
                        }
                        
                        resolve(result);
                    }
                    let provider = _provider;
                    try {
                        if (_unloadProvider) {
                            doAwaitResponse(_unloadProvider.getNextBatch(), (res) => {
                                if (res && !res.rejected) {
                                    let unloadEvts = res.value;
                                    if (unloadEvts && unloadEvts.length) {
                                        // always try to send ones from local storage
                                        provider = _unloadProvider;
                                        return _handleNextBatch(unloadEvts);
                                    }
                                    
    
                                }
                                return _sendNextBatch();
                            });

                        } else {
                            return _sendNextBatch();
                        }
                       
                    } catch(e) {
                        // eslint-disable-next-line no-empty
                        reject(e);
                    }

                    function _sendNextBatch() {
                        return doAwaitResponse(provider.getNextBatch(), (response: AwaitResponse<IStorageTelemetryItem[]>) => {
                            try {
                                if(!response || response.rejected) {
                                    let res = {state: eBatchSendStatus.Failure, data: response.reason};
                                    storeResolve(res);
                                    return;
                                }
                                let evts = response.value || [];
                                return _handleNextBatch(evts);

                            } catch(e) {
                                reject(e);
                            }
                        });
                        
                    }

                    function _handleNextBatch(evts: IStorageTelemetryItem[]) {
                        let result = {state: eBatchSendStatus.Complete, data: null} as IOfflineBatchResponse;
                        if (evts.length) {
                            // make sure doawait has resolve
                            return doAwaitResponse(provider.removeEvents(evts), (res) => {
                                if(res && !res.rejected && res.value) {
                                    let deletedItems = res.value;
                                    for (let lp = 0; lp < deletedItems.length; lp++) {
                                        try {
                                            let evt = evts[lp];
                                            result.data = evt; // add data
                                            if (xhrOverride && xhrOverride.sendPOST) {
                                                evt.attempCnt++;
                                                let sender = xhrOverride.sendPOST; // use transports
                                                let onCompleteCallback = (status: number, headers: {
                                                    [headerName: string]: string;
                                                }, res?: string) => {
                                                 
                                                    if (status == 200) { // status code (e.g: invalid key) drop payload
                                                        result.state = eBatchSendStatus.Complete;
                                                        
                                                    } else {
                                                        let isRetriable = _isRetriable(evt, status);
                                                        if (isRetriable) {
                                                            result.state = eBatchSendStatus.Retry;
                                                            _unloadProvider && _unloadProvider.addEvent(evt.id, evt, _itemCtx);

                                                        } else {
                                                            result.state = eBatchSendStatus.Drop;
                                                        }
                                                    }
                                                    storeResolve(result);
                                                    
                                                };
                                                return doAwaitResponse(sender(evt, onCompleteCallback, sync) as any, (res) => {
                                                    // do nothing, because it should be resolved in callback
                                                });
                                            }
                                            // call resolve
                                            result.state = eBatchSendStatus.Drop;
                                            storeResolve(result);
                                            return;
                                            
                                        } catch (e) {
                                            reject(e);
                                        }
                                    }
                                    // this case should never happen because this function is called after we confirm that evt is available
                                    // add resolve here in case
                                    result.state = eBatchSendStatus.Complete;
                                    storeResolve(result);
                                    return;

                                }
                                // if can not delete first, resolve
                                result.state = eBatchSendStatus.Failure;
                                result.data = res.reason;
                                storeResolve(result);
                                return;
                            });
                        }
                        storeResolve(result);

                    }
                   
                    
                });
            }

            _self.hasStoredBatch = (cb?: (hasBatches: boolean) => void) => {
                return createPromise((resolve, reject) => {
                    if (!_provider) {
                        reject(new Error(NoProviderErrMsg));
                        return;
                    }
                    return doAwaitResponse(_provider.getNextBatch(), (response: AwaitResponse<IStorageTelemetryItem[]>) => {
                        try {
                            let evts = response.value || [];
                            let hasEvts = evts.length > 0;
                            cb && cb(hasEvts);
                            resolve(hasEvts);
                        } catch(e) {
                            reject(e);
                        }
                    });

                });
            }

            _self.cleanStorage = (cb?:(res: IOfflineBatchCleanResponse) => void) => {
                
                return createPromise((resolve, reject) => {
                    // note: doawaitresponse currently returns undefined
                    if (!_provider) {
                        reject(new Error(NoProviderErrMsg));
                        return;
                    }
                    return doAwaitResponse(_provider.clear(), (response: AwaitResponse<IStorageTelemetryItem[]>) => {
                        try {
                            let cnt = 0;
                            if (!response.rejected) {
                                let evts = response.value || [];
                                cnt = evts.length;
                            }
                            let res = {batchCnt: cnt} as IOfflineBatchCleanResponse;
                            cb && cb(res); // get value. make sure to use callback
                            resolve(res); // won't get val

                        } catch(e) {
                            reject(e);
                        }
                    });
                });
                    
                
            }

            _self.teardown = (unloadCtx?: IProcessTelemetryUnloadContext, unloadState?: ITelemetryUnloadState) => {
                _provider && _provider.teardown();
                _initDefaults();
            };

            function _initDefaults() {
                _provider = null;
                _unloadProvider = null;
                _isInitialized = false;
                _maxRetryCnt = null;
                _retryCodes = null;
            }


          

            function _tryGetIndexedDbProvider(providerContext: ILocalStorageProviderContext): IOfflineProvider {
                let newProvider = new IndexedDbProvider(undefined, unloadHookContainer);
                if (!newProvider.initialize(providerContext)) {
                    // Failed to initialize the provider
                    newProvider = null;
                }

                return newProvider as any;
              
            }

            function _tryGetWebStorageProvider(storageType: string, providerContext: ILocalStorageProviderContext): IOfflineProvider {
                let newProvider = new WebStorageProvider(storageType, undefined, unloadHookContainer);
                if (!newProvider.initialize(providerContext)) {
                    // Failed to initialize the provider
                    newProvider = null;
                }

                return newProvider as any;
            }

            function _tryGetCustomProvider(provider: IOfflineProvider, providerContext: ILocalStorageProviderContext, unload?: boolean): IOfflineProvider {
                try {
                    if (provider && provider.initialize(providerContext)) {
                        return provider;
                    }
                } catch (e) {
                    // eslint-disable-next-line no-empty
                }
                
                return null;
            }

            function _initProvider(providerContext: ILocalStorageProviderContext): IOfflineProvider {
                let storageConfig = providerContext.storageConfig;
                let providers = storageConfig.providers;
                let newProvider: IOfflineProvider = null;
                let lp: number = 0;

                // If custom provider is provided, use the custom one instead
                let cmProvider = _tryGetCustomProvider(storageConfig.customProvider, providerContext);
                let cmUnloadProvider = _tryGetCustomProvider(storageConfig.customUnloadProvider, providerContext);
                newProvider = cmProvider;
                _unloadProvider = cmUnloadProvider;
                while (!newProvider && lp < providers.length && lp < MaxStorageProviderConfig) {
                    switch (providers[lp++]) {
                    case eStorageProviders.LocalStorage:
                        newProvider = _tryGetWebStorageProvider("localStorage", providerContext);
                        _unloadProvider = newProvider;
                        break;
                    case eStorageProviders.SessionStorage:
                        newProvider = _tryGetWebStorageProvider("sessionStorage", providerContext);
                        _unloadProvider = newProvider;
                        break;
                    case eStorageProviders.IndexedDb:
                        newProvider = _tryGetIndexedDbProvider(providerContext);
                        _unloadProvider = _tryGetWebStorageProvider("localStorage", providerContext);
                    }
                }
                if (!_unloadProvider) {
                    if (newProvider && newProvider.supportsSyncRequests && newProvider.supportsSyncRequests()) {
                        _unloadProvider = newProvider;
                    } else {
                        _unloadProvider = _tryGetWebStorageProvider("localStorage", providerContext);
                    }
                }

                return newProvider;
            }


            function _getOfflineEvt(batch: IPayloadData) {
                let item = batch as IStorageTelemetryItem;
                // TODO: add details
                let data = item.data;
                if (data) {
                    let isArr = isObject(data);
                    item.isArr = isArr;
                }
                return item;
            }

            /**
             * Checks if the SDK should resend the payload after receiving this status code from the backend.
             * @param statusCode - */

            function _isRetriable(item: IStorageTelemetryItem, statusCode: number): boolean {
                if (!_shouldSend(item)) {
                    return false;
                }
                // retryCodes = [] means should not retry
                if (!isNullOrUndefined(_retryCodes)) {
                    return _retryCodes.length && _retryCodes.indexOf(statusCode) > -1;
                }

                return statusCode === 401 // Unauthorized
                    || statusCode === 403 // Forbidden
                    || statusCode === 408 // Timeout
                    || statusCode === 429 // Too many requests.
                    || statusCode === 500 // Internal server error.
                    || statusCode === 502 // Bad Gateway.
                    || statusCode === 503 // Service unavailable.
                    || statusCode === 504; // Gateway timeout.
            }

            function _shouldSend(item: IStorageTelemetryItem): boolean {
                if (item && item.data) {
                    item.attempCnt =  item.attempCnt || 0;
                    return item.attempCnt <= _maxRetryCnt;
                }
                return false;
            }

        });
    }

    /**
     * Initializes the provider using the config
     * @param providerContext - Storage configuration, endpoint and pipeline services for the provider.
     * @returns True if the provider is initialized and available for use otherwise false
     */
    public initialize(providerContext: ILocalStorageProviderContext) {
        // @DynamicProtoStub - DO NOT add any code as this will be removed during packaging
        return null;
    }

  
    /**
     * Persists a serialized request for a later send attempt.
     * @param batch - Payload, destination and headers to retain.
     * @param cb - Receives the storage result.
     * @param sync - Requests synchronous storage where supported, for example during unload.
     * @returns The storage result, a promise for it, or `undefined` when no operation starts.
     */
    public storeBatch(batch: IPayloadData, cb?: OfflineBatchStoreCallback, sync?: boolean): undefined | IOfflineBatchStoreResponse | IPromise<IOfflineBatchStoreResponse> {
        // @DynamicProtoStub - DO NOT add any code as this will be removed during packaging
        return null;
    }

    /**
     * Attempts to send the next stored batch and applies the configured retry policy on failure.
     * @param cb - Receives the send status and associated data.
     * @param sync - Requests synchronous processing where supported.
     * @param xhrOverride - Transport used to post the stored payload.
     * @param cnt - Reserved batch count. The current implementation requests one batch at a time.
     * @returns The send result, a promise for it, or `undefined` when no operation starts.
     */
    public sendNextBatch(cb?: OfflineBatchCallback, sync?: boolean, xhrOverride?: IXHROverride, cnt?: number): undefined | IOfflineBatchResponse | IPromise<IOfflineBatchResponse> {
        // @DynamicProtoStub - DO NOT add any code as this will be removed during packaging
        return null;

    }
    /**
     * Checks for a pending batch without removing it from storage.
     * @param callback - Receives whether a batch is available.
     * @returns The availability flag, a promise for it, or `undefined` if the check cannot run.
     */
    public hasStoredBatch(callback?: (hasBatches: boolean) => void): undefined | boolean | IPromise<boolean> {
        // @DynamicProtoStub - DO NOT add any code as this will be removed during packaging
        return null;
    }
    
    /**
     * Clears stored batches, including those that have not been transmitted.
     * @param cb - Receives the number of removed batches when cleanup completes.
     * @returns The cleanup result, a promise for it, or `undefined` if no result is available.
     */
    public cleanStorage(cb?:(res: IOfflineBatchCleanResponse) => void ): undefined | IOfflineBatchCleanResponse | IPromise<IOfflineBatchCleanResponse> {
        // @DynamicProtoStub - DO NOT add any code as this will be removed during packaging
        return null;
    }

    /**
     * Releases the handler's storage providers and clears its references to the pipeline.
     * @param unloadCtx - Pipeline context for this unload operation.
     * @param unloadState - Reason and execution mode for unloading.
     */
    public teardown (unloadCtx?: IProcessTelemetryUnloadContext, unloadState?: ITelemetryUnloadState) {
        // @DynamicProtoStub - DO NOT add any code as this will be removed during packaging
        return null;
    }
}
