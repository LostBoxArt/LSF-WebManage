#!/bin/bash

source "$(dirname "$0")/log_utils.sh"

GPFS_BIN_DIR="${GPFS_BIN_DIR:-/usr/lpp/mmfs/bin}"
MMHEALTH_BIN="${GPFS_BIN_DIR}/mmhealth"
MMSTARTUP_BIN="${GPFS_BIN_DIR}/mmstartup"

# Function to show health status of nodes
show_health() {
    local host="$1"
    local user_name="$2"
    
    if [[ -z "$host" ]]; then
        echo "Error: Hostname is required"
        return 1
    fi

    if [[ -z "$user_name" ]]; then
        echo "Error: User name is required"
        return 1
    fi

    if output=$(sudo -n "$MMHEALTH_BIN" node show -N "$host" 2>&1); then
        echo "$output"
        logAction "$host" "Health Status Check" "$user_name" "Completed"
    else
        echo "$output"
        logAction "$host" "Health Status Check" "$user_name" "ERROR - $output"
        return 1
    fi
}

# Function to resolve health events
resolve_event() {
    local event_name="$1"
    local node_scope="$2"
    local user_name="$3"
    
    if [[ -z "$event_name" ]]; then
        echo "Error: Event name is required"
        return 1
    fi

    if [[ -z "$node_scope" ]]; then
        echo "Error: Node scope is required"
        return 1
    fi

    if [[ -z "$user_name" ]]; then
        echo "Error: User name is required"
        return 1
    fi

    # Run the command with the correct syntax
    if output=$(sudo -n "$MMHEALTH_BIN" event resolve "$event_name" -N "$node_scope" 2>&1); then
        logAction "$node_scope" "Resolve Health Event" "$user_name" "$event_name resolved"
        echo "$output"
    else
        logAction "$node_scope" "Resolve Health Event" "$user_name" "ERROR - $output"
        echo "$output"
        return 1
    fi
}

# Function to start GPFS
start_gpfs() {
    local host="$1"
    local user_name="$2"
    
    if [[ -z "$host" ]]; then
        echo "Error: Hostname is required"
        return 1
    fi

    if [[ -z "$user_name" ]]; then
        echo "Error: User name is required"
        return 1
    fi

    output=$(sudo "$MMSTARTUP_BIN" -N "$host" 2>&1)
    echo "$output"
    logAction "$host" "GPFS Startup" "$user_name" "Completed"
}

# Main execution
if [ $# -lt 2 ]; then
    echo "Usage: $0 <action> <arguments...>"
    echo "Actions:"
    echo "  show_health <hostname> <user_name>"
    echo "  resolve_event <event_name> <node_scope> <user_name>"
    echo "  start_gpfs <hostname> <user_name>"
    exit 1
fi

action="$1"
shift

case "$action" in
    show_health)
        show_health "$1" "$2"
        ;;
    resolve_event)
        resolve_event "$1" "$2" "$3"
        ;;
    start_gpfs)
        start_gpfs "$1" "$2"
        ;;
    *)
        echo "Error: Invalid action '$action'"
        exit 1
        ;;
esac
