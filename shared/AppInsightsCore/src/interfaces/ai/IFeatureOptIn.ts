// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { FeatureOptInMode } from "../../enums/ai/FeatureOptInEnums";

/** Opt-in mode and configuration overrides for a single feature. */
export interface IFeatureOptInDetails {
    /**
     * sets feature opt-in mode
     * @default undefined
     */
    mode?: FeatureOptInMode;
    /**
     * Overrides applied when the feature is enabled. Use dotted paths for nested settings,
     * for example `{ "extensionConfig.AjaxDependencyPlugin.disableAjaxTracking": false }`.
     * @default undefined
     */
    onCfg?: {[field: string]: any};
    /**
     * Overrides applied when the feature is disabled. Use dotted paths for nested settings,
     * for example `{ "extensionConfig.AjaxDependencyPlugin.disableAjaxTracking": true }`.
     * @default undefined
     */
    offCfg?: {[field: string]: any};
    /**
     * define if should block any changes from cdn cfg, if set to true, cfgValue will be applied under all scenarios
     * @default false
     */
    blockCdnCfg?: boolean;
}

/** Feature settings indexed by the names used by the SDK and remote configuration. */
export interface IFeatureOptIn {[feature: string]: IFeatureOptInDetails}
