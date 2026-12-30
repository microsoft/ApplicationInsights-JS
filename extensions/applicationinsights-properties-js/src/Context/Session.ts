// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

import dynamicProto from "@microsoft/dynamicproto-js";
import {
    IAppInsightsCore, ICookieMgr, IDiagnosticLogger, ISession, ISessionManager, IUnloadHookContainer, _eInternalMessageId, _throwInternal,
    dateNow, dumpObj, eLoggingSeverity, getExceptionName, isFunction, newId, onConfigChange, safeGetCookieMgr, safeGetLogger,
    utlCanUseLocalStorage, utlGetLocalStorage, utlSetLocalStorage
} from "@microsoft/applicationinsights-core-js";

const SESSION_COOKIE_NAME = "ai_session";
const ACQUISITION_SPAN = 86400000; // 24 hours in ms
const RENEWAL_SPAN = 1800000; // 30 minutes in ms
const COOKIE_UPDATE_INTERVAL = 60000 // 1 minute in ms

/** Session lifetime, identifier generation and cookie settings used by the session manager. */
export interface ISessionConfig {
    /** Maximum inactivity interval in milliseconds before the next activity starts a new session. */
    readonly sessionRenewalMs?: number;
    /** Maximum session lifetime in milliseconds, measured from acquisition even if the user remains active. */
    readonly sessionExpirationMs?: number;
    /** Prefix used to distinguish persisted session state for SDK instances sharing a site. */
    readonly namePrefix?: string;
    /** Suffix appended to the session cookie name to isolate sessions on the same domain. */
    readonly sessionCookiePostfix?: string;
    /** Requested character length of newly generated session identifiers. */
    readonly idLength?: number;
    /**
     * Custom session ID generator. Receives the configured identifier length and returns the new ID.
     * @param idLength - Requested number of characters in the generated session identifier.
     */
    readonly getNewId?: (idLength?: number) => string;

    /**
     * Domain previously used to scope the session cookie.
     * @deprecated Avoid using this value to override the cookie manager cookie domain.
     */
    cookieDomain?: string;
}

/** Session identifier and timestamps used to determine when a session must be renewed. */
export class Session implements ISession {
    /**
     * The session ID.
     */
    public id?: string;

    /**
     * The date at which this guid was generated.
     * Per the spec the ID will be regenerated if more than acquisitionSpan milliseconds elapsed from this time.
     */
    public acquisitionDate?: number;

    /**
     * The date at which this session ID was last reported.
     * This value should be updated whenever telemetry is sent using this ID.
     * Per the spec the ID will be regenerated if more than renewalSpan milliseconds elapse from this time with no activity.
     */
    public renewalDate?: number;
}

/** Maintains the automatic session across page loads and renews it on inactivity or expiration. */
export class _SessionManager implements ISessionManager {

    public automaticSession: Session;

    /**
     * Creates a session manager that uses the configured cookie and storage settings.
     * @param config - Session timeouts and identifier options.
     * @param core - SDK instance providing the cookie manager and diagnostics.
     * @param unloadHookContainer - Tracks subscriptions to release on unload.
     */
    constructor(config: ISessionConfig, core?: IAppInsightsCore, unloadHookContainer?: IUnloadHookContainer) {
        let self = this;
        let _storageNamePrefix: string;
        let _cookieUpdatedTimestamp: number;
        let _logger: IDiagnosticLogger = safeGetLogger(core);
        let _cookieManager: ICookieMgr = safeGetCookieMgr(core);
        let _sessionExpirationMs: number;
        let _sessionRenewalMs: number;

        dynamicProto(_SessionManager, self, (_self) => {
   
            if (!config) {
                config = ({} as any);
            }
    
            let unloadHook = onConfigChange(config, (details) => {
                _sessionExpirationMs = config.sessionExpirationMs || ACQUISITION_SPAN;
                _sessionRenewalMs = config.sessionRenewalMs || RENEWAL_SPAN;
        
                // sessionCookiePostfix takes the preference if it is configured, otherwise takes namePrefix if configured.
                const sessionCookiePostfix = config.sessionCookiePostfix || config.namePrefix || "";
    
                _storageNamePrefix = SESSION_COOKIE_NAME + sessionCookiePostfix;
            });

            unloadHookContainer && unloadHookContainer.add(unloadHook);

            _self.automaticSession = new Session();

            _self.update = () => {
                // Always using Date getTime() as there is a bug in older IE instances that causes the performance timings to have the hi-bit set eg 0x800000000 causing
                // the number to be incorrect.
                const nowMs = dateNow();

                let isExpired = false;
                const session = _self.automaticSession;
                if (!session.id) {
                    isExpired = !_initializeAutomaticSession(session, nowMs);
                }

                if (!isExpired && _sessionExpirationMs > 0) {
                    const timeSinceAcqMs = nowMs - session.acquisitionDate;
                    const timeSinceRenewalMs = nowMs - session.renewalDate;
                    isExpired = timeSinceAcqMs < 0 || timeSinceRenewalMs < 0;           // expired if the acquisition or last renewal are in the future
                    isExpired = isExpired || timeSinceAcqMs > _sessionExpirationMs;     // expired if the time since acquisition is more than session Expiration
                    isExpired = isExpired || timeSinceRenewalMs > _sessionRenewalMs;    // expired if the time since last renewal is more than renewal period
                }
        
                // renew if acquisitionSpan or renewalSpan has elapsed
                if (isExpired) {
                    // update automaticSession so session state has correct id
                    _renew(nowMs);
                } else {
                    // do not update the cookie more often than cookieUpdateInterval
                    if (!_cookieUpdatedTimestamp || nowMs - _cookieUpdatedTimestamp > COOKIE_UPDATE_INTERVAL) {
                        _setCookie(session, nowMs);
                    }
                }
            };
        
            /**
             *  Record the current state of the automatic session and store it in our cookie string format
             *  into the browser's local storage. This is used to restore the session data when the cookie
             *  expires.
             */
            _self.backup = () => {
                const session = _self.automaticSession;
                _setStorage(session.id, session.acquisitionDate, session.renewalDate);
            };

            /**
             * Use config.namePrefix + ai_session cookie data or local storage data (when the cookie is unavailable) to
             * initialize the automatic session.
             * @returns true if values set otherwise false
             */
            function _initializeAutomaticSession(session: ISession, now: number): boolean {
                let isValid = false;
                const cookieValue = _cookieManager.get(_storageNamePrefix);
                if (cookieValue && isFunction(cookieValue.split)) {
                    isValid = _initializeAutomaticSessionWithData(session, cookieValue);
                } else {
                    // There's no cookie, but we might have session data in local storage
                    // This can happen if the session expired or the user actively deleted the cookie
                    // We only want to recover data if the cookie is missing from expiry. We should respect the user's wishes if the cookie was deleted actively.
                    // The User class handles this for us and deletes our local storage object if the persistent user cookie was removed.
                    const storageValue = utlGetLocalStorage(_logger, _storageNamePrefix);
                    if (storageValue) {
                        isValid = _initializeAutomaticSessionWithData(session, storageValue);
                    }
                }
        
                return isValid || !!session.id;
            }
        
            /**
             * Extract id, acquisitionDate, and renewalDate from an ai_session payload string and
             * use this data to initialize automaticSession.
             *
             * @param sessionData - The string stored in an ai_session cookie or local storage backup
             * @returns true if values set otherwise false
             */
            function _initializeAutomaticSessionWithData(session: ISession, sessionData: string) {
                let isValid = false;
                const sessionReset = ", session will be reset";
                const tokens = sessionData.split("|");
        
                if (tokens.length >= 2) {
                    try {
                        const acqMs = +tokens[1] || 0;
                        const renewalMs = +tokens[2] || 0;
                        if (isNaN(acqMs) || acqMs <= 0) {
                            _throwInternal(_logger,
                                eLoggingSeverity.WARNING,
                                _eInternalMessageId.SessionRenewalDateIsZero,
                                "AI session acquisition date is 0" + sessionReset);
                        } else if (isNaN(renewalMs) || renewalMs <= 0) {
                            _throwInternal(_logger,
                                eLoggingSeverity.WARNING,
                                _eInternalMessageId.SessionRenewalDateIsZero,
                                "AI session renewal date is 0" + sessionReset);
                        } else if (tokens[0]) {
                            // Everything looks valid so set the values
                            session.id = tokens[0];
                            session.acquisitionDate = acqMs;
                            session.renewalDate = renewalMs;
                            isValid = true;
                        }
                    } catch (e) {
                        _throwInternal(_logger,
                            eLoggingSeverity.CRITICAL,
                            _eInternalMessageId.ErrorParsingAISessionCookie,
                            "Error parsing ai_session value [" + (sessionData || "") + "]" + sessionReset + " - " + getExceptionName(e),
                            { exception: dumpObj(e) });
                    }
                }

                return isValid;
            }
        
            function _renew(nowMs: number) {
                let getNewId = config.getNewId || newId;
                _self.automaticSession.id = getNewId(config.idLength || 22);
                _self.automaticSession.acquisitionDate = nowMs;
        
                _setCookie(_self.automaticSession, nowMs);
        
                // If this browser does not support local storage, fire an internal log to keep track of it at this point
                if (!utlCanUseLocalStorage()) {
                    _throwInternal(_logger,
                        eLoggingSeverity.WARNING,
                        _eInternalMessageId.BrowserDoesNotSupportLocalStorage,
                        "Browser does not support local storage. Session durations will be inaccurate.");
                }
            }
        
            function _setCookie(session: ISession, nowMs: number) {
                let acq = session.acquisitionDate;
                session.renewalDate = nowMs;

                let renewalPeriodMs = _sessionRenewalMs;

                // Set cookie to expire after the session expiry time passes or the session renewal deadline, whichever is sooner
                // Expiring the cookie will cause the session to expire even if the user isn't on the page
                const acqTimeLeftMs = (acq +_sessionExpirationMs) - nowMs;
                const cookie = [session.id, acq, nowMs];
                let maxAgeSec = 0;
        
                if (acqTimeLeftMs < renewalPeriodMs) {
                    maxAgeSec = acqTimeLeftMs / 1000;
                } else {
                    maxAgeSec = renewalPeriodMs / 1000;
                }
        
                const cookieDomain = config.cookieDomain || null;

                // if sessionExpirationMs is set to 0, it means the expiry is set to 0 for this session cookie
                // A cookie with 0 expiry in the session cookie will never expire for that browser session.  If the browser is closed the cookie expires.
                // Depending on the browser, another instance does not inherit this cookie, however, another tab will
                _cookieManager.set(_storageNamePrefix, cookie.join("|"), _sessionExpirationMs > 0 ? maxAgeSec : null, cookieDomain);
                _cookieUpdatedTimestamp = nowMs;
            }
        
            function _setStorage(guid: string, acq: number, renewal: number) {
                // Keep data in local storage to retain the last session id, allowing us to cleanly end the session when it expires
                // Browsers that don't support local storage won't be able to end sessions cleanly from the client
                // The server will notice this and end the sessions itself, with loss of accurate session duration
                utlSetLocalStorage(_logger, _storageNamePrefix, [guid, acq, renewal].join("|"));
            }
        });
    }

    public update() {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }

    /**
     *  Record the current state of the automatic session and store it in our cookie string format
     *  into the browser's local storage. This is used to restore the session data when the cookie
     *  expires.
     */
    public backup() {
        // @DynamicProtoStub -- DO NOT add any code as this will be removed during packaging
    }
}
