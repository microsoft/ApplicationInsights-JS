// Copyright (c) Microsoft Corporation. All rights reserved.
// Licensed under the MIT License.

const MICROSOFT_APPLICATIONINSIGHTS_NAME = "Microsoft.ApplicationInsights.";
const MICROSOFT_DOT = "microsoft.";
const CLIENT_DOT = "client.";
const HTTP_DOT = "http.";
const NET_DOT = "net.";
const PEER_DOT = "peer.";
const EXCEPTION_DOT = "exception.";
const ENDUSER_DOT = "enduser.";
const URL_DOT = "url.";
const DB_DOT = "db.";
const NETWORK_DOT = "network.";

/** Attribute key for the percentage of telemetry retained by Azure Monitor sampling. */
export const AzureMonitorSampleRate = MICROSOFT_DOT + "sample_rate";
/** Attribute key containing the custom event name to use in Application Insights. */
export const ApplicationInsightsCustomEventName = MICROSOFT_DOT + "custom_event.name";
/** Microsoft-specific attribute key for the network address of the originating client. */
export const MicrosoftClientIp = MICROSOFT_DOT + CLIENT_DOT + "ip";

/** Application Insights telemetry name for a diagnostic message. */
export const ApplicationInsightsMessageName = MICROSOFT_APPLICATIONINSIGHTS_NAME + "Message";
/** Application Insights telemetry name for an exception. */
export const ApplicationInsightsExceptionName = MICROSOFT_APPLICATIONINSIGHTS_NAME + "Exception";
/** Application Insights telemetry name for a page view. */
export const ApplicationInsightsPageViewName = MICROSOFT_APPLICATIONINSIGHTS_NAME + "PageView";
/** Application Insights telemetry name for an availability test. */
export const ApplicationInsightsAvailabilityName = MICROSOFT_APPLICATIONINSIGHTS_NAME + "Availability";
/** Application Insights telemetry name for a custom event. */
export const ApplicationInsightsEventName = MICROSOFT_APPLICATIONINSIGHTS_NAME + "Event";

/** Attribute key that selects the Application Insights data type when converting telemetry. */
export const ApplicationInsightsBaseType = "_MS.baseType";
/** Value of `_MS.baseType` for a diagnostic message. */
export const ApplicationInsightsMessageBaseType = "MessageData";
/** Value of `_MS.baseType` for an exception. */
export const ApplicationInsightsExceptionBaseType = "ExceptionData";
/** Value of `_MS.baseType` for a page view. */
export const ApplicationInsightsPageViewBaseType = "PageViewData";
/** Value of `_MS.baseType` for an availability test. */
export const ApplicationInsightsAvailabilityBaseType = "AvailabilityData";
/** Value of `_MS.baseType` for a custom event. */
export const ApplicationInsightsEventBaseType = "EventData";

/** Attribute key for the authenticated end user's identifier. Avoid directly identifying values. */
export const ATTR_ENDUSER_ID = ENDUSER_DOT + "id";
/** Attribute key for a pseudonymous user identifier used to correlate activity. */
export const ATTR_ENDUSER_PSEUDO_ID = ENDUSER_DOT + "pseudo_id";
/** Span attribute for the matched route template, not the individual request path. */
export const ATTR_HTTP_ROUTE = HTTP_DOT + "route";

/** Legacy span attribute for the remote peer's IP address. */
export const SEMATTRS_NET_PEER_IP = NET_DOT + PEER_DOT + "ip";
/** Legacy span attribute for the remote peer's host name. */
export const SEMATTRS_NET_PEER_NAME = NET_DOT + PEER_DOT + "name";
/** Legacy span attribute for the local host's IP address. */
export const SEMATTRS_NET_HOST_IP = NET_DOT + "host.ip";
/** Span attribute for the logical name of the remote service. */
export const SEMATTRS_PEER_SERVICE = PEER_DOT + "service";
/** Legacy key for the user agent. New instrumentation uses `user_agent.original`. */
export const SEMATTRS_HTTP_USER_AGENT = HTTP_DOT + "user_agent";
/** Legacy key for the HTTP method. New instrumentation uses `http.request.method`. */
export const SEMATTRS_HTTP_METHOD = HTTP_DOT + "method";
/** Legacy key for the absolute request URL. New instrumentation uses `url.full`. */
export const SEMATTRS_HTTP_URL = HTTP_DOT + "url";
/** Legacy key for the HTTP status. New instrumentation uses `http.response.status_code`. */
export const SEMATTRS_HTTP_STATUS_CODE = HTTP_DOT + "status_code";
/** Span attribute for the matched route template, not the individual request path. */
export const SEMATTRS_HTTP_ROUTE = HTTP_DOT + "route";
/** Legacy span attribute for the HTTP host header value. */
export const SEMATTRS_HTTP_HOST = HTTP_DOT + "host";
/** Legacy span attribute identifying the database technology, such as `mysql`. */
export const SEMATTRS_DB_SYSTEM = DB_DOT + "system";
/** Legacy span attribute for database statement text. Omit sensitive literals. */
export const SEMATTRS_DB_STATEMENT = DB_DOT + "statement";
/** Legacy span attribute for the database operation name, such as `SELECT`. */
export const SEMATTRS_DB_OPERATION = DB_DOT + "operation";
/** Legacy span attribute for the database being accessed. */
export const SEMATTRS_DB_NAME = DB_DOT + "name";
/** Span attribute identifying the remote procedure call framework, such as `grpc`. */
export const SEMATTRS_RPC_SYSTEM = "rpc.system";
/** Span attribute for the numeric gRPC response status, distinct from the HTTP status. */
export const SEMATTRS_RPC_GRPC_STATUS_CODE = "rpc.grpc.status_code";
/** Attribute key for the exception's type or class name. */
export const SEMATTRS_EXCEPTION_TYPE = EXCEPTION_DOT + "type";
/** Attribute key for the message of a recorded exception. */
export const SEMATTRS_EXCEPTION_MESSAGE = EXCEPTION_DOT + "message";
/** Attribute key for the stack trace captured with an exception. */
export const SEMATTRS_EXCEPTION_STACKTRACE = EXCEPTION_DOT + "stacktrace";
/** Legacy key for the HTTP scheme. New instrumentation uses `url.scheme`. */
export const SEMATTRS_HTTP_SCHEME = HTTP_DOT + "scheme";
/** Legacy span attribute for the HTTP request target, including the path and optional query. */
export const SEMATTRS_HTTP_TARGET = HTTP_DOT + "target";
/** Legacy HTTP span attribute for the protocol version. */
export const SEMATTRS_HTTP_FLAVOR = HTTP_DOT + "flavor";
/** Legacy span attribute for the network transport protocol. */
export const SEMATTRS_NET_TRANSPORT = NET_DOT + "transport";
/** Legacy span attribute for the local host name. */
export const SEMATTRS_NET_HOST_NAME = NET_DOT + "host.name";
/** Legacy span attribute for the local host port. */
export const SEMATTRS_NET_HOST_PORT = NET_DOT + "host.port";
/** Legacy span attribute for the remote peer's port. */
export const SEMATTRS_NET_PEER_PORT = NET_DOT + PEER_DOT + "port";
/** Legacy HTTP span attribute for the originating client's network address. */
export const SEMATTRS_HTTP_CLIENT_IP = HTTP_DOT + "client_ip";
/** Attribute key for the authenticated end user's identifier. Avoid directly identifying values. */
export const SEMATTRS_ENDUSER_ID = ENDUSER_DOT + "id";

/** Span attribute for the originating client's host name or network address. */
export const ATTR_CLIENT_ADDRESS = CLIENT_DOT + "address";
/** Span attribute for the port used by the client to initiate the connection. */
export const ATTR_CLIENT_PORT = CLIENT_DOT + "port";
/** Span attribute for the server's host name or address, which may differ from a proxy's address. */
export const ATTR_SERVER_ADDRESS = "server.address";
/** Span attribute for the port at which the target server accepts requests. */
export const ATTR_SERVER_PORT = "server.port";
/** Span attribute for the absolute request URL. Redact credentials and sensitive query values before recording it. */
export const ATTR_URL_FULL = URL_DOT + "full";
/** Span attribute for the path component of a URL, without the query or fragment. */
export const ATTR_URL_PATH = URL_DOT + "path";
/** Span attribute for the query component without the leading `?`. Omit sensitive values. */
export const ATTR_URL_QUERY = URL_DOT + "query";
/** Span attribute for the URL scheme, such as `https`. */
export const ATTR_URL_SCHEME = URL_DOT + "scheme";
/** Span attribute that classifies a failed operation by error type rather than individual message. */
export const ATTR_ERROR_TYPE = "error.type";
/** Span attribute for the address of the local endpoint of the connection. */
export const ATTR_NETWORK_LOCAL_ADDRESS = NETWORK_DOT + "local.address";
/** Span attribute for the local socket port. */
export const ATTR_NETWORK_LOCAL_PORT = NETWORK_DOT + "local.port";
/** Span attribute for the protocol used by the operation, such as `http`. */
export const ATTR_NETWORK_PROTOCOL_NAME = NETWORK_DOT + "protocol.name";
/** Span attribute for the address of the directly connected network peer. */
export const ATTR_NETWORK_PEER_ADDRESS = NETWORK_DOT + PEER_DOT + "address";
/** Span attribute for the remote socket port. */
export const ATTR_NETWORK_PEER_PORT = NETWORK_DOT + PEER_DOT + "port";
/** Span attribute for the negotiated protocol version. */
export const ATTR_NETWORK_PROTOCOL_VERSION = NETWORK_DOT + "protocol.version";
/** Span attribute identifying the transport used by the connection, such as `tcp`. */
export const ATTR_NETWORK_TRANSPORT = NETWORK_DOT + "transport";
/** Attribute key for the original user agent string provided by the client. */
export const ATTR_USER_AGENT_ORIGINAL = "user_agent.original";
/** Span attribute for the HTTP request method, such as `GET` or `POST`. */
export const ATTR_HTTP_REQUEST_METHOD = HTTP_DOT + "request.method";
/** Span attribute for the numeric HTTP response status. */
export const ATTR_HTTP_RESPONSE_STATUS_CODE = HTTP_DOT + "response.status_code";
/** Attribute key for the exception's type or class name. */
export const ATTR_EXCEPTION_TYPE = EXCEPTION_DOT + "type";
/** Attribute key for the message of a recorded exception. */
export const ATTR_EXCEPTION_MESSAGE = EXCEPTION_DOT + "message";
/** Attribute key for the stack trace captured with an exception. */
export const ATTR_EXCEPTION_STACKTRACE = EXCEPTION_DOT + "stacktrace";
/** Attribute key for the authenticated end user's identifier. Avoid directly identifying values. */
export const EXP_ATTR_ENDUSER_ID = ENDUSER_DOT + "id";
/** Attribute key for a pseudonymous user identifier used to correlate activity. */
export const EXP_ATTR_ENDUSER_PSEUDO_ID = ENDUSER_DOT + "pseudo_id";
/** Experimental attribute used to distinguish synthetic traffic from ordinary user activity. */
export const EXP_ATTR_SYNTHETIC_TYPE = "synthetic.type";


/** Value of the `db.system` span attribute for MongoDB. */
export const DBSYSTEMVALUES_MONGODB = "mongodb";
/** Value of the `db.system` span attribute for Azure Cosmos DB. */
export const DBSYSTEMVALUES_COSMOSDB = "cosmosdb";
/** Value of the `db.system` span attribute for MySQL. */
export const DBSYSTEMVALUES_MYSQL = "mysql";
/** Value of the `db.system` span attribute for PostgreSQL. */
export const DBSYSTEMVALUES_POSTGRESQL = "postgresql";
/** Value of the `db.system` span attribute for Redis. */
export const DBSYSTEMVALUES_REDIS = "redis";
/** Value of the `db.system` span attribute for IBM Db2. */
export const DBSYSTEMVALUES_DB2 = "db2";
/** Value of the `db.system` span attribute for Apache Derby. */
export const DBSYSTEMVALUES_DERBY = "derby";
/** Value of the `db.system` span attribute for MariaDB. */
export const DBSYSTEMVALUES_MARIADB = "mariadb";
/** Value of the `db.system` span attribute for Microsoft SQL Server. */
export const DBSYSTEMVALUES_MSSQL = "mssql";
/** Value of the `db.system` span attribute for Oracle Database. */
export const DBSYSTEMVALUES_ORACLE = "oracle";
/** Value of the `db.system` span attribute for SQLite. */
export const DBSYSTEMVALUES_SQLITE = "sqlite";
/** Value of the `db.system` span attribute for an otherwise unclassified SQL database. */
export const DBSYSTEMVALUES_OTHER_SQL = "other_sql";
/** Value of the `db.system` span attribute for HSQLDB. */
export const DBSYSTEMVALUES_HSQLDB = "hsqldb";
/** Value of the `db.system` span attribute for H2. */
export const DBSYSTEMVALUES_H2 = "h2";
