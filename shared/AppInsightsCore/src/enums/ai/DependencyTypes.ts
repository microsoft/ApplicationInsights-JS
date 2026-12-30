// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import { createEnumStyle } from "../EnumHelperFuncs";

/** Standard dependency categories used to describe external calls, such as HTTP and SQL. */
export const enum eDependencyTypes {
    InProc = "InProc",
    QueueMessage = "Queue Message",
    Sql = "SQL",
    Http = "Http",
    Grpc = "GRPC",
    Wcf = "WCF Service",
}

/** Standard dependency categories used to describe external calls, such as HTTP and SQL. */
export const DependencyTypes = (/* @__PURE__ */ createEnumStyle<typeof eDependencyTypes>({
    /**
     * InProc
     */
    InProc: eDependencyTypes.InProc,

    /**
     * Quene Message
     */
    QueueMessage: eDependencyTypes.QueueMessage,

    /**
     * Sql
     */
    Sql: eDependencyTypes.Sql,

    /**
     * Http
     */
    Http: eDependencyTypes.Http,

    /**
     * Grpc
     */
    Grpc: eDependencyTypes.Grpc,

    /**
     * Wcf
     */
    Wcf: eDependencyTypes.Wcf
}));

/** A predefined dependency category or a custom technology name. */
export type DependencyTypes = string | eDependencyTypes;