// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { strNotSpecified } from "../../constants/Constants";
import { FieldType } from "../../enums/ai/Enums";
import { IConfiguration } from "../../interfaces/ai/IConfiguration";
import { IDiagnosticLogger } from "../../interfaces/ai/IDiagnosticLogger";
import { IPageViewPerformanceTelemetry } from "../../interfaces/ai/IPageViewPerformanceTelemetry";
import { IPageViewPerfData } from "../../interfaces/ai/contracts/IPageViewPerfData";
import { ISerializable } from "../../interfaces/ai/telemetry/ISerializable";
import { dataSanitizeMeasurements, dataSanitizeProperties, dataSanitizeString, dataSanitizeUrl } from "./Common/DataSanitizer";
import { PageViewPerformanceDataType } from "./DataTypes";
import { PageViewPerformanceEnvelopeType } from "./EnvelopeTypes";

/** Ingestion payload for the network, request, response and DOM processing portions of a page load. */
export class PageViewPerformance implements IPageViewPerfData, ISerializable {
    /**
     * Envelope name template for a page load timing breakdown. The sender substitutes the instrumentation key for `{0}`.
     * @deprecated Use the constant PageViewPerformanceEnvelopeType instead.
     */
    public static envelopeType = PageViewPerformanceEnvelopeType;

    /**
     * Value of `baseType` identifying the payload for a page load timing breakdown.
     * @deprecated Use the constant PageViewPerformanceDataType instead.
     */
    public static dataType = PageViewPerformanceDataType;

    public aiDataContract = {
        ver: FieldType.Required,
        name: FieldType.Default,
        url: FieldType.Default,
        duration: FieldType.Default,
        perfTotal: FieldType.Default,
        networkConnect: FieldType.Default,
        sentRequest: FieldType.Default,
        receivedResponse: FieldType.Default,
        domProcessing: FieldType.Default,
        properties: FieldType.Default,
        measurements: FieldType.Default
    };

    /**
     * Schema version
     */
    public ver: number; // = 2;

    /**
     * Event name. Keep it low cardinality to allow proper grouping and useful metrics.
     */
    public name: string;
  
    /**
     * Collection of custom properties.
     */
    public properties: any; // = {};
  
    /**
     * Collection of custom measurements.
     */
    public measurements: any; // = {};
  
    /**
     * Request URL with all query string parameters
     */
    public url: string;
 
    /**
     * Request duration in format: DD.HH:MM:SS.MMMMMM. For a page view (PageViewData), this is the duration. For a page view with performance information (PageViewPerfData), this is the page load time. Must be less than 1000 days.
     */
    public duration: string;
  
    /**
     * Identifier of a page view instance. Used for correlation between page view and other telemetry items.
     */
    public id: string;
  
    /**
     * Performance total in TimeSpan 'G' (general long) format: d:hh:mm:ss.fffffff
     */
    public perfTotal: string;

    /**
     * Network connection time in TimeSpan 'G' (general long) format: d:hh:mm:ss.fffffff
     */
    public networkConnect: string;
  
    /**
     * Sent request time in TimeSpan 'G' (general long) format: d:hh:mm:ss.fffffff
     */
    public sentRequest: string;
  
    /**
     * Received response time in TimeSpan 'G' (general long) format: d:hh:mm:ss.fffffff
     */
    public receivedResponse: string;
  
    /**
     * DOM processing time in TimeSpan 'G' (general long) format: d:hh:mm:ss.fffffff
     */
    public domProcessing: string;
  
    /**
     * Constructs a new instance of the PageEventTelemetry object
     * @param logger - Receives sanitization diagnostics.
     * @param name - Display name of the page.
     * @param url - Page location.
     * @param unused - Reserved for compatibility with older callers.
     * @param properties - Custom page dimensions.
     * @param measurements - Additional numeric measurements.
     * @param cs4BaseData - Browser timing fields to copy into the payload.
     * @param config - URL redaction settings.
     */
    constructor(logger: IDiagnosticLogger, name: string, url: string, unused: number, properties?: { [key: string]: string },
        measurements?: { [key: string]: number }, cs4BaseData?: IPageViewPerformanceTelemetry, config?: IConfiguration) {
        let _self = this;

        _self.ver = 2;
        _self.url = dataSanitizeUrl(logger, url, config);
        _self.name = dataSanitizeString(logger, name) || strNotSpecified;

        _self.properties = dataSanitizeProperties(logger, properties);
        _self.measurements = dataSanitizeMeasurements(logger, measurements);

        if (cs4BaseData) {
            _self.domProcessing = cs4BaseData.domProcessing;
            _self.duration = cs4BaseData.duration;
            _self.networkConnect = cs4BaseData.networkConnect;
            _self.perfTotal = cs4BaseData.perfTotal;
            _self.receivedResponse = cs4BaseData.receivedResponse;
            _self.sentRequest = cs4BaseData.sentRequest;
        }
    }
}
