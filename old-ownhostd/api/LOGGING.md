# API Logging

The API server now includes comprehensive logging to track all requests and operations.

## Log Format

All logs are prefixed with `[API]` or `[HTTP]` for easy filtering.

## Startup Logs

When the server starts, you'll see:

```
[API] Starting server on :9898
[API] Available endpoints:
[API]   GET    /servers - List all servers
[API]   GET    /servers/running - List running servers
[API]   POST   /servers/create - Create a new server
[API]   POST   /servers/start - Start a server
[API]   DELETE /servers/delete - Delete a server
[API]   POST   /servers/command - Send command to server
[API]   GET    /servers/logs - Stream server logs
```

## HTTP Request/Response Logging

Every HTTP request is logged with:
- Request method and path
- Client IP address
- Query parameters (if present)
- Response status code
- Response size in bytes
- Request duration

**Example:**
```
[HTTP] --> GET /servers from 127.0.0.1:54321
[HTTP] <-- GET /servers - 200 OK (142 bytes, 2.345ms)
```

**With query parameters:**
```
[HTTP] --> POST /servers/start from 127.0.0.1:54322
[HTTP]     Query: name=minecraft-server
[HTTP] <-- POST /servers/start - 200 OK (45 bytes, 123.456ms)
```

## Operation Logs

Each API operation logs its actions:

### List Servers
```
[HTTP] --> GET /servers from 127.0.0.1:54323
[API] Listed 3 total server(s)
[HTTP] <-- GET /servers - 200 OK (98 bytes, 1.234ms)
```

### Create Server
```
[HTTP] --> POST /servers/create from 127.0.0.1:54324
[API] Creating server 'my-minecraft' from template 'minecraft'
[API] Successfully created server 'my-minecraft'
[HTTP] <-- POST /servers/create - 201 Created (52 bytes, 45.678ms)
```

### Start Server
```
[HTTP] --> POST /servers/start from 127.0.0.1:54325
[HTTP]     Query: name=my-minecraft
[API] Starting server 'my-minecraft'
[API] Successfully started server 'my-minecraft'
[HTTP] <-- POST /servers/start - 200 OK (48 bytes, 234.567ms)
```

### Send Command
```
[HTTP] --> POST /servers/command from 127.0.0.1:54326
[HTTP]     Query: name=my-minecraft
[API] Sending command to server 'my-minecraft': say Hello World
[API] Successfully sent command to server 'my-minecraft'
[HTTP] <-- POST /servers/command - 200 OK (46 bytes, 12.345ms)
```

### Stream Logs
```
[HTTP] --> GET /servers/logs from 127.0.0.1:54327
[HTTP]     Query: name=my-minecraft&follow=true
[API] Streaming logs for server 'my-minecraft' (follow=true)
... [streaming continues] ...
[API] Client disconnected while streaming logs for 'my-minecraft': write tcp 127.0.0.1:9898->127.0.0.1:54327: broken pipe
```

Or when completed normally:
```
[API] Finished streaming logs for server 'my-minecraft' (4096 bytes)
[HTTP] <-- GET /servers/logs - 200 OK (4096 bytes, 5m23.456s)
```

### Delete Server
```
[HTTP] --> DELETE /servers/delete from 127.0.0.1:54328
[HTTP]     Query: name=my-minecraft
[API] Deleting server 'my-minecraft'
[API] Successfully deleted server 'my-minecraft'
[HTTP] <-- DELETE /servers/delete - 200 OK (47 bytes, 567.890ms)
```

## Error Logs

When errors occur, they're logged with details:

### Missing Parameters
```
[HTTP] --> POST /servers/start from 127.0.0.1:54329
[API] Start server request missing name parameter
[HTTP] <-- POST /servers/start - 400 Bad Request (52 bytes, 0.123ms)
```

### Invalid Request Body
```
[HTTP] --> POST /servers/create from 127.0.0.1:54330
[API] Failed to decode create server request: invalid character '}' looking for beginning of value
[HTTP] <-- POST /servers/create - 400 Bad Request (38 bytes, 0.234ms)
```

### Operation Failures
```
[HTTP] --> POST /servers/start from 127.0.0.1:54331
[HTTP]     Query: name=nonexistent
[API] Starting server 'nonexistent'
[API] Failed to start server 'nonexistent': server nonexistent does not exist
[HTTP] <-- POST /servers/start - 500 Internal Server Error (67 bytes, 1.456ms)
```

## Filtering Logs

You can filter logs by prefix:

```bash
# Only HTTP request/response logs
./ownhostd 2>&1 | grep '\[HTTP\]'

# Only API operation logs
./ownhostd 2>&1 | grep '\[API\]'

# All logs for a specific server
./ownhostd 2>&1 | grep 'my-minecraft'

# Only errors (4xx/5xx responses)
./ownhostd 2>&1 | grep -E '(4[0-9]{2}|5[0-9]{2})'
```

## Benefits

1. **Request Tracking** - See every request that comes in and its outcome
2. **Performance Monitoring** - Response times are logged for each request
3. **Debugging** - Detailed error messages help diagnose issues
4. **Audit Trail** - Know exactly what operations were performed and when
5. **Traffic Analysis** - Understand API usage patterns
6. **Client Monitoring** - Track which clients are making requests
