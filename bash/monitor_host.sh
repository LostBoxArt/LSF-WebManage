#!/bin/bash

source "$(dirname "$0")/log_utils.sh"

# Function to check if host has jobs
check_host_jobs() {
    local host="$1"
    # Use -noheader for cleaner parsing (no need for NR==2)
    # Column 5 is RUN (running jobs), not NJOBS
    local job_count=$(bhosts -w -noheader "$host" 2>/dev/null | awk '{print $5}')
    
    if [[ "$job_count" =~ ^[0-9]+$ ]]; then
        echo "$job_count"
    else
        echo "-1"  # Error code for host not found
    fi
}

# Main monitoring function
monitor_host() {
    local all_args=("$@")  # Capture all arguments
    
    # Remove --no-log flag if it exists in any position
    local filtered_args=()
    for arg in "${all_args[@]}"; do
        if [[ "$arg" != "--no-log" ]]; then
            filtered_args+=("$arg")
        fi
    done
    
    # Check if we have at least 3 arguments (hosts, username, reason)
    if [ ${#filtered_args[@]} -lt 3 ]; then
        echo "Error: Not enough arguments provided"
        echo "Usage: $0 <hostname> <user_name> <reason> [--no-log]"
        return 1
    fi
    
    local hosts="${filtered_args[0]}"
    local user_name="${filtered_args[1]}"
    local reason="${filtered_args[2]}"

    # Convert space-separated hosts into array
    IFS=' ' read -r -a host_array <<< "$hosts"
    
    # Process each host
    for host in "${host_array[@]}"; do
        # Validate host exists
        if ! bhosts "$host" >/dev/null 2>&1; then
            echo "Error: Host $host not found"
            failures=$((failures + 1))
            continue
        fi

        # Check current host status (using -noheader for cleaner parsing)
        current_status=$(bhosts -w -noheader "$host" 2>/dev/null | awk '{print $2}')
        
        if [ "$current_status" != "closed_Adm" ]; then
            # Only close if not already closed
            if ! badmin hclose -C "$reason (Monitoring requested by: $user_name)" "$host"; then
                echo "Error: Failed to close host $host"
                failures=$((failures + 1))
                continue
            fi
            
            echo "Host $host closed for monitoring by $user_name. Reason: $reason"
        else
            echo "Host $host is already closed, continuing with monitoring"
        fi

        # Check for running jobs
        job_count=$(check_host_jobs "$host")
        if [ "$job_count" == "-1" ]; then
            echo "Error: Could not retrieve job information for host $host"
            failures=$((failures + 1))
            continue
        fi
    done

    [[ $failures -eq 0 ]]
}

# Main execution
if [ $# -lt 3 ]; then
    echo "Usage: $0 <hostname> <user_name> <reason> [--no-log]"
    exit 1
fi

# Pass all arguments to the function
monitor_host "$@" 