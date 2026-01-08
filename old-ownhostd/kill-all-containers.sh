#!/bin/bash

# Stop and remove all containers with the ownhost-server- prefix

echo "Stopping and removing all ownhost-server-* containers..."

# Get all container IDs that match the pattern
containers=$(docker ps -a --filter "name=ownhost-server-" --format "{{.ID}}")

if [ -z "$containers" ]; then
    echo "No ownhost-server-* containers found."
    exit 0
fi

# Count containers
count=$(echo "$containers" | wc -l)
echo "Found $count container(s)"

# Stop and remove each container
echo "$containers" | while read -r container_id; do
    container_name=$(docker inspect --format='{{.Name}}' "$container_id" | sed 's/^\///')
    echo "  Stopping and removing: $container_name ($container_id)"
    docker stop "$container_id" > /dev/null 2>&1
    docker rm "$container_id" > /dev/null 2>&1
done

echo "Done! All ownhost-server-* containers have been stopped and removed."
