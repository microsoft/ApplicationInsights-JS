// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

/** Local feature preference used together with remote configuration to decide whether a feature runs. */
export const enum FeatureOptInMode {
    /**
     * not set, completely depends on cdn cfg
     */
    none = 1,
    /**
     * try to not apply config from cdn
     */
    disable = 2,
    /**
     * try to apply config from cdn
     */
    enable = 3
}

/** Remote configuration modes that determine whether a feature is enabled or disabled by the CDN. */
export const enum CdnFeatureMode {
    /**
     * not set, user defined/config defaults value will be used
     */
    none = 1,
    /**
     * config from cdn will Not be applied
     */
    disable = 2,
    /**
     * try to apply config from cdn
     */
    enable = 3,
     /**
     * force enable
     */
    forceOn = 4,
     /**
      * force disable
      */
    forceOff = 5
}