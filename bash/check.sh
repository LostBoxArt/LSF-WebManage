#!/bin/bash

# Function to display output in whiptail
display_output() {
    local title="$1"
    local output="$2"
    whiptail --title "$title" --msgbox "$output" 0 0
}

# Function to check host status
check_host_status() {
    local host="$1"
    local output

    output=$(bhosts -l "$host" 2>/dev/null)
    host_name=$(echo "$output" | grep -m 1 "HOST" | awk '{print $2}')
    status=$(echo "$output" | grep -A 1 "STATUS" | tail -n 1 | awk '{print $1}')
    admin_action_comment=$(echo "$output" | grep -m 1 "ADMIN ACTION COMMENT" | sed -E 's/.*COMMENT: "(.*)"/\1/')
    running_jobs=$(echo "$output" | grep -A 1 "STATUS" | tail -n 1 | awk '{print $6}')

    if [ -n "$host_name" ] && [ -n "$status" ]; then
        if [[ "$status" == "ok" || "$status" == "open" ]]; then
            reason="OPEN"
        elif [[ "$status" == "closed_Full" ]]; then
            reason="FULL"
        else
            reason="${admin_action_comment:-N/A}"
        fi
    else
        status="Not found or unable to retrieve details"
        reason="N/A"
    fi

    echo "Host: $host_name, Status: $status, Running Jobs: $running_jobs, Reason: $reason"
}

# Function to check closed hosts
check_closed_hosts() {
    local sort_by="$1"
    local closed_hosts
    # Use -noheader for cleaner parsing
    closed_hosts=$(bhosts -w -noheader | grep closed_A | awk '{print $1}')  # Get closed hosts

    if [[ -z "$closed_hosts" ]]; then
        echo "No closed hosts found."
        return
    fi

    # Process each host and store results in an array
    declare -a results
    closed_count=0
    for host in $closed_hosts; do
        # Get host status details
        output=$(bhosts -l "$host" 2>/dev/null)
        
        # Extract basic info
        host_name=$(echo "$output" | grep -m 1 "HOST" | awk '{print $2}')
        status=$(echo "$output" | grep -A 1 "STATUS" | tail -n 1 | awk '{print $1}')
        running_jobs=$(echo "$output" | grep -A 1 "STATUS" | tail -n 1 | awk '{print $6}')
        admin_action_comment=$(echo "$output" | grep -m 1 "ADMIN ACTION COMMENT" | sed -E 's/.*COMMENT: "(.*)"/\1/')

        # Set reason based on status
        if [[ "$status" == "ok" || "$status" == "open" ]]; then
            reason="OPEN"
        elif [[ "$status" == "closed_Full" ]]; then
            reason="FULL"
        else
            reason="${admin_action_comment:-N/A}"
        fi

        # Store the formatted output in the array with both hostname and jobs for sorting
        results+=("$host_name|$running_jobs|Host: $host_name, Status: $status, Running Jobs: $running_jobs, Reason: $reason")
        ((closed_count++))
    done

    # Sort and print results
    if [[ "$sort_by" == "jobs" ]]; then
        # Sort by number of running jobs (numerically, ascending)
        printf '%s\n' "${results[@]}" | sort -t'|' -k2,2n | cut -d'|' -f3-
    else
        # Sort by hostname
        printf '%s\n' "${results[@]}" | sort -t'|' -k1,1 | cut -d'|' -f3-
    fi

    # Print summary
    echo "Total closed hosts found: $closed_count"
}

# Main execution
if [[ "$1" == "--closed" ]]; then
    sort_by="name"
    if [[ "$2" == "--sort" && "$3" == "jobs" ]]; then
        sort_by="jobs"
    fi
    check_closed_hosts "$sort_by"
elif [[ "$1" == "--status" ]]; then
    if [[ -n "$2" ]]; then
        check_host_status "$2"
    else
        echo "Error: No hostname provided for status check."
        echo "Usage: $0 --status <hostname>"
    fi
else
    echo "Usage: $0 --closed [--sort {name|jobs}] OR $0 --status <hostname>"
    echo "This script checks the status of closed hosts or a specific host."
fi