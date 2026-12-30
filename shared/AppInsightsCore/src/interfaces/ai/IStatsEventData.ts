// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

/**
 * This interface contains details of stats beat event(s) that are sent to the server.
 * It contains the start time of the event and the duration of the event.
 */
export interface IStatsEventData {
    /** Timestamp marking the beginning of the statistics collection interval. */
    startTime: number;
    /** Elapsed time covered by the statistics event, when available. */
    duration?: number;
}