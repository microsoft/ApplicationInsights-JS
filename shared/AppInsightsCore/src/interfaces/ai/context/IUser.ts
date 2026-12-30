// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

/** Anonymous and authenticated user identifiers and cookie state for the current client. */
export interface IUser {
    /**
     * The telemetry configuration.
     */
    config: any;

    /**
     * The user ID.
     */
    id: string;

    /**
     * Authenticated user id
     */
    authenticatedId: string;

    /**
     * The account ID.
     */
    accountId: string;

    /**
     * The account acquisition date.
     */
    accountAcquisitionDate: string;

    /**
     * The localId
     */
    localId: string;

    /**
     * A flag indicating whether this represents a new user
     */
    isNewUser?: boolean;

    /**
     * A flag indicating whether the user cookie has been set
     */
    isUserCookieSet?: boolean;
}

/** User context with operations to update identity and clear authenticated state on sign-out. */
export interface IUserContext extends IUser {
    /**
     * Associates subsequent telemetry with a signed-in user. Clear the context on sign-out.
     * @param authenticatedUserId - Opaque user identifier. Do not use a name or email address.
     * @param accountId - Optional account identifier shared by users of the same account.
     * @param storeInCookie - Persist the identifiers across page loads. Defaults to `false`.
     */
    setAuthenticatedUserContext(authenticatedUserId: string, accountId?: string, storeInCookie?: boolean): void;
    /** Removes the authenticated user and account identifiers and clears their cookie without changing the anonymous user ID. */
    clearAuthenticatedUserContext(): void;
    /**
     * Updates the anonymous user identity and its cookie when needed.
     * @param userId - Optional replacement anonymous ID. Omit to let the SDK generate an ID when needed.
     */
    update (userId?: string): void;
}