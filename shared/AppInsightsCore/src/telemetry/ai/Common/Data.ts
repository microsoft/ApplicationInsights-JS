// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { FieldType } from "../../../enums/ai/Enums";
import { IData } from "../../../interfaces/ai/contracts/IData";
import { ISerializable } from "../../../interfaces/ai/telemetry/ISerializable";

/**
 * Typed telemetry payload placed inside an Application Insights ingestion envelope.
 * @deprecated - will be removed in future releases as this was only used by the applicationinsights-channel-js package.
 * And it no longer uses this class.
 */
export class Data<TDomain> implements IData<TDomain>, ISerializable {

    /**
     * The data contract for serializing this object.
     */
    public aiDataContract = {
        baseType: FieldType.Required,
        baseData: FieldType.Required
    }

    /**
     * Name of item (B section) if any. If telemetry data is derived straight from this, this should be null.
     */
    public baseType: string;

    /**
     * Container for data item (B section).
     */
    public baseData: TDomain;

    /**
     * Constructs a new instance of telemetry data.
     * @param baseType - Ingestion type name for the wrapped data.
     * @param data - Telemetry payload matching that type.
     */
    constructor(baseType: string, data: TDomain) {
        this.baseType = baseType;
        this.baseData = data;
    }
}
