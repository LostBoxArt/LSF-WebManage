#!/bin/bash
LOG_DIR="${LOG_DIR:-/var/log/lsf-webmanage}"
LOG_FILE="${LOG_FILE:-$LOG_DIR/manage.log}"

logAction() {
    local host="$1"
    local action="$2"
    local user="$3"
    local result="$4"
    local should_email="${5:-false}"
    local timestamp=$(date -u +"%Y-%m-%dT%H:%M:%S.%3NZ")
    
    # Ensure log directory exists
    mkdir -p "$(dirname "$LOG_FILE")"
    
    echo "${timestamp} - [${host}] [${action}] [${user}] [${result}]" >> "$LOG_FILE"
}

# Alias for backward compatibility
log() {
    logAction "$1" "$2" "$3" "$4" "false"
}