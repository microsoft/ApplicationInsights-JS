// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

export type ConnectionStringKey = "authorization" | "instrumentationkey" | "ingestionendpoint" | "location" | "endpointsuffix";

/** Parsed connection string fields indexed by their lowercase names. */
export type ConnectionString = { [key in ConnectionStringKey]?: string };