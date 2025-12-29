#!/usr/bin/env bash

set -e

VERSIONS=(8 16 17 21)
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

cd "$SCRIPT_DIR"

for VERSION in "${VERSIONS[@]}"; do
    echo "Building Docker image for Java $VERSION..."
    docker build \
        --build-arg JAVA_VERSION=$VERSION \
        -t firesquid/mcserver-java-$VERSION \
        .

    if [ $? -eq 0 ]; then
        echo "✓ Successfully built firesquid/mcserver-java-$VERSION"
    else
        echo "✗ Failed to build firesquid/mcserver-java-$VERSION"
        exit 1
    fi
    echo ""
done

echo "All Docker images built successfully!"
echo ""
echo "Built images:"
for VERSION in "${VERSIONS[@]}"; do
    echo "  - firesquid/mcserver-java-$VERSION"
done
