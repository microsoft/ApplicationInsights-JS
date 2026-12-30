// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { IProcessTelemetryContext, ISessionManager, ITelemetryContext, ITelemetryItem } from "@microsoft/applicationinsights-core-js";

/** Context used by the properties plugin to enrich each outgoing telemetry item in place. */
export interface IPropTelemetryContext extends ITelemetryContext {
    readonly sessionManager: ISessionManager; // The session manager that manages session on the base of cookies.

    /**
     * Adds the explicitly assigned session ID or falls back to the automatic session.
     * @param evt - Telemetry item to update in place.
     * @param itemCtx - Processing context for this item.
     */
    applySessionContext(evt: ITelemetryItem, itemCtx?: IProcessTelemetryContext): void;
    /**
     * Copies the configured operating system information into the OS extension.
     * @param event - Telemetry item to update in place.
     * @param itemCtx - Processing context for this item.
     */
    applyOperatingSystemContxt(event: ITelemetryItem, itemCtx?: IProcessTelemetryContext): void;
    /**
     * Adds the configured application version and build to the item tags.
     * @param event - Telemetry item to update in place.
     * @param itemCtx - Processing context for this item.
     */
    applyApplicationContext(event: ITelemetryItem, itemCtx?: IProcessTelemetryContext): void;
    /**
     * Copies available device identifiers, model and device type into the device extension.
     * @param event - Telemetry item to update in place.
     * @param itemCtx - Processing context for this item.
     */
    applyDeviceContext(event: ITelemetryItem, itemCtx?: IProcessTelemetryContext): void;
    /**
     * Adds SDK and agent versions and, for page views and diagnostic logs, available loader information.
     * @param event - Telemetry item to update in place.
     * @param itemCtx - Processing context for this item.
     */
    applyInternalContext(event: ITelemetryItem, itemCtx?: IProcessTelemetryContext): void;
    /**
     * Adds the location IP tag when a location address is configured.
     * @param event - Telemetry item to update in place.
     * @param itemCtx - Processing context for this item.
     */
    applyLocationContext(event: ITelemetryItem, itemCtx?: IProcessTelemetryContext): void;
    /**
     * Fills missing trace ID, parent ID and operation name without replacing values already on the item.
     * @param event - Telemetry item to update in place.
     * @param itemCtx - Processing context for this item.
     */
    applyOperationContext(event: ITelemetryItem, itemCtx?: IProcessTelemetryContext): void;
    /**
     * Copies the configured browser context into the web extension.
     * @param event - Telemetry item to update in place.
     * @param itemCtx - Processing context for this item.
     */
    applyWebContext(event: ITelemetryItem, itemCtx?: IProcessTelemetryContext): void;
    /**
     * Adds available anonymous and authenticated user identifiers and the account tag.
     * @param event - Telemetry item to update in place.
     * @param itemCtx - Processing context for this item.
     */
    applyUserContext(event: ITelemetryItem, itemCtx?: IProcessTelemetryContext): void;
    /**
     * Removes empty context extensions after enrichment so they are not serialized.
     * @param event - Telemetry item to update in place.
     * @param itemCtx - Processing context for this item.
     */
    cleanUp(event:ITelemetryItem, itemCtx?: IProcessTelemetryContext): void;
}
