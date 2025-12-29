#!/bin/bash
set -e

# If command line args are provided, use them; otherwise use environment variables
if [ $# -gt 0 ]; then
    COMMAND="$@"
fi

# Check if FRP is disabled
FRP_ENABLED=true
if [ "$DISABLE_FRP" = "true" ] || [ "$DISABLE_FRP" = "1" ]; then
    FRP_ENABLED=false
    echo "FRP is disabled, skipping reverse proxy setup"
fi

# Validate required environment variables
if [ "$FRP_ENABLED" = "true" ]; then
    if [ -z "$FRP_SERVER" ]; then
        echo "Error: FRP_SERVER environment variable not set"
        exit 1
    fi

    if [ -z "$FRP_PORT" ]; then
        echo "Error: FRP_PORT environment variable not set"
        exit 1
    fi

    if [ -z "$PORTS" ]; then
        echo "Error: PORTS environment variable not set"
        exit 1
    fi
fi

if [ -z "$COMMAND" ]; then
    echo "Error: COMMAND environment variable not set (or provide command as arguments)"
    exit 1
fi

# Start FRP client if enabled
if [ "$FRP_ENABLED" = "true" ]; then
    # Generate frpc configuration
    cat > /tmp/frpc.toml <<EOF
serverAddr = "$FRP_SERVER"
serverPort = $FRP_PORT
EOF

    # Add authentication if provided
    if [ -n "$FRP_TOKEN" ]; then
        cat >> /tmp/frpc.toml <<EOF
auth.token = "$FRP_TOKEN"
EOF
    fi

    # Add proxy configurations for each port
    # Expected format: PORTS="25565:25565 25566:25566"
    PROXY_NUM=0
    for port_mapping in $PORTS; do
        # Split on colon
        LOCAL_PORT="${port_mapping%%:*}"
        REMOTE_PORT="${port_mapping##*:}"

        cat >> /tmp/frpc.toml <<EOF

[[proxies]]
name = "proxy_$PROXY_NUM"
type = "tcp"
localIP = "127.0.0.1"
localPort = $LOCAL_PORT
remotePort = $REMOTE_PORT
EOF

        PROXY_NUM=$((PROXY_NUM + 1))
    done

    echo "Starting frp client..."
    echo "Server: $FRP_SERVER:$FRP_PORT"
    echo "Port mappings: $PORTS"
    frpc -c /tmp/frpc.toml &
    FRP_PID=$!

    # Give frpc a moment to start
    sleep 2
fi

echo "Starting application command: $COMMAND"
eval "$COMMAND" &
APP_PID=$!

# Function to handle shutdown
shutdown() {
    echo "Shutting down..."
    if [ "$FRP_ENABLED" = "true" ]; then
        kill $FRP_PID $APP_PID 2>/dev/null
        wait $FRP_PID $APP_PID 2>/dev/null
    else
        kill $APP_PID 2>/dev/null
        wait $APP_PID 2>/dev/null
    fi
    exit 0
}

trap shutdown SIGTERM SIGINT

# Wait for either process to exit
if [ "$FRP_ENABLED" = "true" ]; then
    wait -n $FRP_PID $APP_PID
    # If one exits, kill the other and exit
    kill $FRP_PID $APP_PID 2>/dev/null
    wait $FRP_PID $APP_PID 2>/dev/null
else
    wait $APP_PID
fi

exit 0
