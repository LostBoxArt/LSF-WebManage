#!/bin/bash

# LSF-WebManage TUI Installation Script
# Enhanced with robust error handling, validation, and best practices

# Strict error handling
set -euo pipefail

# --- Configuration ---
readonly INSTALL_DIR="/usr/local/sbin"
readonly MANAGE_COMMAND_NAME="manage"
readonly CONFIG_DIR="/etc/lsf-webmanage"
readonly CONFIG_FILE="$CONFIG_DIR/config.json"
readonly PROFILE_SCRIPT="/etc/profile.d/manage.sh"
readonly COMPLETION_SCRIPT="/etc/bash_completion.d/manage"
readonly ALLOWED_GROUPS="${ALLOWED_GROUPS:-webmanage}" # Comma-separated list of groups allowed execute access besides root
readonly MIN_NODE_VERSION="20"
readonly LOCKFILE="/tmp/lsf-webmanage-install.lock"
readonly BACKUP_DIR="/tmp/lsf-webmanage-backup-$(date +%Y%m%d_%H%M%S)"

# Color codes for output
readonly RED='\033[0;31m'
readonly GREEN='\033[0;32m'  
readonly YELLOW='\033[1;33m'
readonly BLUE='\033[0;34m'
readonly NC='\033[0m' # No Color

# Global variables
SCRIPT_DIR=""
BASE_PATH=""
CLI_PATH=""
WRAPPER_SCRIPT_PATH=""
ROLLBACK_NEEDED=false
CLEANUP_ONLY=false

# --- Enhanced Helper Functions ---

# Logging functions with colors and timestamps
log_info() {
    echo -e "${BLUE}[$(date +'%Y-%m-%d %H:%M:%S')] INFO:${NC} $1"
}

log_success() {
    echo -e "${GREEN}[$(date +'%Y-%m-%d %H:%M:%S')] SUCCESS:${NC} $1"
}

log_warning() {
    echo -e "${YELLOW}[$(date +'%Y-%m-%d %H:%M:%S')] WARNING:${NC} $1" >&2
}

log_error() {
    echo -e "${RED}[$(date +'%Y-%m-%d %H:%M:%S')] ERROR:${NC} $1" >&2
}

# Show usage information
show_usage() {
    echo "Usage: $0 [OPTIONS]"
    echo
    echo "OPTIONS:"
    echo "  --cleanup-only    Remove all old installations and exit (no new installation)"
    echo "  --help           Show this help message"
    echo
    echo "EXAMPLES:"
    echo "  $0                    # Normal installation with automatic cleanup"
    echo "  $0 --cleanup-only     # Only remove old installations"
    echo
}

# Parse command line arguments
parse_arguments() {
    while [[ $# -gt 0 ]]; do
        case $1 in
            --cleanup-only)
                CLEANUP_ONLY=true
                shift
                ;;
            --help|-h)
                show_usage
                exit 0
                ;;
            *)
                log_error "Unknown option: $1"
                show_usage
                exit 1
                ;;
        esac
    done
}

# Enhanced cleanup function
cleanup() {
    local exit_code=$?
    log_info "Performing cleanup..."
    
    # Remove lock file
    [[ -f "$LOCKFILE" ]] && rm -f "$LOCKFILE"
    
    # Perform rollback if needed and requested
    if [[ $ROLLBACK_NEEDED == true ]] && [[ $exit_code -ne 0 ]] && [[ $CLEANUP_ONLY == false ]]; then
        log_warning "Installation failed, attempting rollback..."
        perform_rollback
    fi
    
    exit $exit_code
}

# Set up trap for cleanup on exit
trap cleanup EXIT INT TERM

# Comprehensive cleanup of all old installations
comprehensive_cleanup() {
    log_info "Performing comprehensive cleanup of all old installations..."
    
    local cleanup_items_found=false
    
    # --- Remove Old Executables ---
    log_info "Cleaning up old executables..."
    local old_executables=(
        "/usr/local/sbin/manage"
        "/usr/local/bin/manage"
        "/usr/bin/manage"
        "/usr/sbin/manage"
        "/usr/local/sbin/hostmgr"           # Very old name
        "/usr/local/bin/hostmgr"
        "/usr/bin/hostmgr"
        "/usr/local/sbin/lsf-webmanage"
        "/usr/local/bin/lsf-webmanage"
        "/usr/local/sbin/manage-cli"
        "/usr/local/bin/manage-cli"
    )
    
    for exe in "${old_executables[@]}"; do
        if [[ -f "$exe" ]]; then
            log_info "Removing old executable: $exe"
            rm -f "$exe" && cleanup_items_found=true
        fi
    done
    
    # --- Remove Old Configuration Directories ---
    log_info "Cleaning up old configuration directories..."
    local old_config_dirs=(
        "/etc/manage"
        "/etc/hostmgr"
        "/usr/local/etc/lsf-webmanage"
    )
    
    for config_dir in "${old_config_dirs[@]}"; do
        if [[ -d "$config_dir" ]]; then
            log_info "Removing old config directory: $config_dir"
            rm -rf "$config_dir" && cleanup_items_found=true
        fi
    done
    
    # --- Remove Old PATH and Environment Scripts ---
    log_info "Cleaning up PATH and environment modifications..."
    local old_profile_scripts=(
        "/etc/profile.d/manage.sh"
        "/etc/profile.d/lsf-webmanage.sh"
        "/etc/profile.d/hostmgr.sh"
        "/etc/profile.d/host_management.sh"
        "/etc/profile.d/manage-cli.sh"
    )
    
    for script in "${old_profile_scripts[@]}"; do
        if [[ -f "$script" ]]; then
            log_info "Removing old profile script: $script"
            rm -f "$script" && cleanup_items_found=true
        fi
    done
    
    # --- Remove Old Bash Completion Scripts ---
    log_info "Cleaning up bash completion scripts..."
    local old_completion_scripts=(
        "/etc/bash_completion.d/manage"
        "/etc/bash_completion.d/lsf-webmanage"
        "/etc/bash_completion.d/hostmgr"
        "/etc/bash_completion.d/manage-cli"
        "/usr/share/bash-completion/completions/manage"
        "/usr/share/bash-completion/completions/lsf-webmanage"
        "/usr/share/bash-completion/completions/hostmgr"
    )
    
    for completion in "${old_completion_scripts[@]}"; do
        if [[ -f "$completion" ]]; then
            log_info "Removing old completion script: $completion"
            rm -f "$completion" && cleanup_items_found=true
        fi
    done
    
    # --- Remove Old Symlinks ---
    log_info "Cleaning up old symlinks..."
    local potential_symlinks=(
        "/usr/local/sbin/manage"
        "/usr/local/bin/manage"
        "/usr/bin/manage"
        "/usr/sbin/manage"
    )
    
    for link in "${potential_symlinks[@]}"; do
        if [[ -L "$link" ]]; then
            log_info "Removing old symlink: $link"
            rm -f "$link" && cleanup_items_found=true
        fi
    done
    
    # --- Clean NPM Global Packages ---
    log_info "Cleaning up old npm global installations..."
    if command -v npm >/dev/null 2>&1; then
        local npm_packages=("lsf-webmanage-cli" "manage-cli" "hostmgr-cli")
        for package in "${npm_packages[@]}"; do
            if npm list -g "$package" >/dev/null 2>&1; then
                log_info "Removing npm global package: $package"
                npm uninstall -g "$package" 2>/dev/null && cleanup_items_found=true
            fi
        done
    fi
    
    # --- Remove Old Service Files ---
    log_info "Cleaning up old service files..."
    local old_service_files=(
        "/etc/systemd/system/manage.service"
        "/etc/systemd/system/hostmgr.service"
        "/etc/init.d/manage"
        "/etc/init.d/hostmgr"
    )
    
    for service in "${old_service_files[@]}"; do
        if [[ -f "$service" ]]; then
            log_info "Removing old service file: $service"
            # Stop service if running
            local service_name=$(basename "$service" .service)
            if systemctl is-active "$service_name" >/dev/null 2>&1; then
                systemctl stop "$service_name" 2>/dev/null
            fi
            if systemctl is-enabled "$service_name" >/dev/null 2>&1; then
                systemctl disable "$service_name" 2>/dev/null
            fi
            rm -f "$service" && cleanup_items_found=true
        fi
    done
    
    # Reload systemd if we removed any service files
    if systemctl daemon-reload 2>/dev/null; then
        log_info "Reloaded systemd daemon"
    fi
    
    # --- Remove Old Log Files ---
    log_info "Cleaning up old log files..."
    local old_log_files=(
        "/var/log/lsf-webmanage.log"
        "/var/log/manage.log"
        "/var/log/hostmgr.log"
        "/tmp/manage-*.log"
    )
    
    for log_pattern in "${old_log_files[@]}"; do
        # Use glob expansion for patterns with wildcards
        if [[ "$log_pattern" == *"*"* ]]; then
            for log_file in $log_pattern; do
                if [[ -f "$log_file" ]]; then
                    log_info "Removing old log file: $log_file"
                    rm -f "$log_file" && cleanup_items_found=true
                fi
            done
        else
            if [[ -f "$log_pattern" ]]; then
                log_info "Removing old log file: $log_pattern"
                rm -f "$log_pattern" && cleanup_items_found=true
            fi
        fi
    done
    
    # --- Remove Old Backup Directories ---
    log_info "Cleaning up old backup directories..."
    local old_backup_patterns=(
        "/tmp/lsf-webmanage-backup-*"
        "/tmp/manage-backup-*"
        "/tmp/hostmgr-backup-*"
        "/var/backups/lsf-webmanage-*"
    )
    
    for backup_pattern in "${old_backup_patterns[@]}"; do
        for backup_dir in $backup_pattern; do
            if [[ -d "$backup_dir" ]]; then
                # Only remove backups older than 30 days to be safe
                if find "$backup_dir" -maxdepth 0 -type d -mtime +30 2>/dev/null | grep -q .; then
                    log_info "Removing old backup directory: $backup_dir"
                    rm -rf "$backup_dir" && cleanup_items_found=true
                else
                    log_info "Keeping recent backup directory: $backup_dir"
                fi
            fi
        done
    done
    
    # --- Clean User-specific Configurations ---
    log_info "Cleaning up user-specific configurations..."
    local user_config_files=(
        "$HOME/.manage-cli.json"
        "$HOME/.lsf-webmanage.json"
        "$HOME/.hostmgr.json"
        "$HOME/.config/lsf-webmanage.json"
    )
    
    for user_config in "${user_config_files[@]}"; do
        if [[ -f "$user_config" ]]; then
            log_info "Removing user config file: $user_config"
            rm -f "$user_config" && cleanup_items_found=true
        fi
    done
    
    # --- Remove Old Installation Directories ---
    log_info "Cleaning up old installation directories..."
    local old_install_dirs=(
        "/usr/local/lib/lsf-webmanage"
        "/usr/local/share/lsf-webmanage"
    )
    
    for install_dir in "${old_install_dirs[@]}"; do
        if [[ -d "$install_dir" ]]; then
            log_info "Removing old installation directory: $install_dir"
            rm -rf "$install_dir" && cleanup_items_found=true
        fi
    done
    
    # --- Clean Shell History References (be careful here) ---
    log_info "Cleaning up shell aliases and functions..."
    local shell_config_files=(
        "/etc/bash.bashrc"
        "/etc/bashrc"
        "/etc/profile"
    )
    
    for shell_config in "${shell_config_files[@]}"; do
        if [[ -f "$shell_config" ]]; then
            # Check for and remove any aliases or functions related to old installations
            if grep -q "alias.*manage\|alias.*hostmgr\|alias.*lsf-webmanage" "$shell_config" 2>/dev/null; then
                log_info "Found old aliases in $shell_config, creating backup and cleaning..."
                cp "$shell_config" "${shell_config}.backup.$(date +%Y%m%d_%H%M%S)"
                sed -i '/^alias \(manage\|hostmgr\|lsf-webmanage\)=/d' "$shell_config"
                cleanup_items_found=true
            fi
        fi
    done
    
    # --- Clear Command Hash Cache ---
    log_info "Clearing command hash cache..."
    hash -r 2>/dev/null || true
    
    # --- Final Cleanup Report ---
    if [[ $cleanup_items_found == true ]]; then
        log_success "Comprehensive cleanup completed - old installation traces removed"
    else
        log_info "No old installation traces found - system is clean"
    fi
    
    # --- Verify Cleanup ---
    verify_cleanup_completion
}

# Verify that cleanup was successful
verify_cleanup_completion() {
    log_info "Verifying cleanup completion..."
    
    local remaining_items=()
    
    # Check for any remaining executables
    if command -v manage >/dev/null 2>&1; then
        local manage_path=$(which manage)
        remaining_items+=("Executable still found: $manage_path")
    fi
    
    # Check for any remaining config directories
    if [[ -d "/etc/lsf-webmanage" ]]; then
        remaining_items+=("Config directory still exists: /etc/lsf-webmanage")
    fi
    
    # Check for profile scripts
    if [[ -f "/etc/profile.d/manage.sh" ]]; then
        remaining_items+=("Profile script still exists: /etc/profile.d/manage.sh")
    fi
    
    # Report results
    if [[ ${#remaining_items[@]} -eq 0 ]]; then
        log_success "Cleanup verification passed - no remaining traces found"
    else
        log_warning "Some items may still remain after cleanup:"
        for item in "${remaining_items[@]}"; do
            log_warning "  - $item"
        done
    fi
}

# Lock mechanism to prevent concurrent installations
acquire_lock() {
    if [[ -f "$LOCKFILE" ]]; then
        local lock_pid
        lock_pid=$(cat "$LOCKFILE" 2>/dev/null || echo "unknown")
        if kill -0 "$lock_pid" 2>/dev/null; then
            log_error "Another installation is already running (PID: $lock_pid)"
            exit 1
        else
            log_warning "Removing stale lock file"
            rm -f "$LOCKFILE"
        fi
    fi
    
    echo $$ > "$LOCKFILE"
    log_info "Acquired installation lock"
}

# Create backup of existing installation
create_backup() {
    log_info "Creating backup of existing installation..."
    mkdir -p "$BACKUP_DIR"
    
    # Backup existing files if they exist
    [[ -f "$WRAPPER_SCRIPT_PATH" ]] && cp "$WRAPPER_SCRIPT_PATH" "$BACKUP_DIR/"
    [[ -f "$CONFIG_FILE" ]] && cp "$CONFIG_FILE" "$BACKUP_DIR/"
    [[ -f "$PROFILE_SCRIPT" ]] && cp "$PROFILE_SCRIPT" "$BACKUP_DIR/"
    [[ -f "$COMPLETION_SCRIPT" ]] && cp "$COMPLETION_SCRIPT" "$BACKUP_DIR/"
    
    log_success "Backup created at: $BACKUP_DIR"
    ROLLBACK_NEEDED=true
}

# Rollback function
perform_rollback() {
    if [[ ! -d "$BACKUP_DIR" ]]; then
        log_warning "No backup directory found, cannot rollback"
        return 1
    fi
    
    log_info "Performing rollback..."
    
    # Restore backed up files
    [[ -f "$BACKUP_DIR/$(basename "$WRAPPER_SCRIPT_PATH")" ]] && cp "$BACKUP_DIR/$(basename "$WRAPPER_SCRIPT_PATH")" "$WRAPPER_SCRIPT_PATH"
    [[ -f "$BACKUP_DIR/config.json" ]] && cp "$BACKUP_DIR/config.json" "$CONFIG_FILE"
    [[ -f "$BACKUP_DIR/manage.sh" ]] && cp "$BACKUP_DIR/manage.sh" "$PROFILE_SCRIPT"
    [[ -f "$BACKUP_DIR/manage" ]] && cp "$BACKUP_DIR/manage" "$COMPLETION_SCRIPT"
    
    log_success "Rollback completed"
}

# Enhanced system checks
check_system_requirements() {
    log_info "Checking system requirements..."
    
    # Check if running as root
    if [[ $EUID -ne 0 ]]; then
        log_error "This script must be run as root (use sudo)"
        exit 1
    fi
    
    # Check available disk space (require at least 100MB)
    local available_space
    available_space=$(df /usr/local 2>/dev/null | awk 'NR==2 {print $4}' || echo "0")
    if [[ $available_space -lt 102400 ]]; then # 100MB in KB
        log_error "Insufficient disk space. At least 100MB required in /usr/local"
        exit 1
    fi
    
    # Check for required commands
    local required_commands=("curl" "mkdir" "chmod" "chown")
    for cmd in "${required_commands[@]}"; do
        if ! command -v "$cmd" >/dev/null 2>&1; then
            log_error "Required command '$cmd' not found"
            exit 1
        fi
    done
    
    # Check network connectivity
    if ! curl -f -s --max-time 10 https://www.google.com >/dev/null 2>&1; then
        log_warning "Network connectivity check failed. Installation may fail if Node.js needs to be downloaded."
        read -p "Continue anyway? (y/N): " -n 1 -r
        echo
        if [[ ! $REPLY =~ ^[Yy]$ ]]; then
            log_info "Installation cancelled by user"
            exit 0
        fi
    fi
    
    log_success "System requirements check passed"
}

# Initialize script paths with validation
initialize_paths() {
    log_info "Initializing script paths..."
    
    # Determine script's own directory (enhanced method)
    local source="${BASH_SOURCE[0]}"
    while [[ -h "$source" ]]; do
        SCRIPT_DIR="$(cd -P "$(dirname "$source")" >/dev/null 2>&1 && pwd)"
        source="$(readlink "$source")"
        [[ $source != /* ]] && source="$SCRIPT_DIR/$source"
    done
    SCRIPT_DIR="$(cd -P "$(dirname "$source")" >/dev/null 2>&1 && pwd)"
    
    BASE_PATH="$SCRIPT_DIR"
    CLI_PATH="$BASE_PATH/bin/manage-cli.js"
    WRAPPER_SCRIPT_PATH="$INSTALL_DIR/$MANAGE_COMMAND_NAME"
    
    # Validate paths
    if [[ ! -d "$BASE_PATH" ]]; then
        log_error "Base path does not exist: $BASE_PATH"
        exit 1
    fi
    
    if [[ ! -f "$CLI_PATH" ]]; then
        log_error "CLI script not found: $CLI_PATH"
        exit 1
    fi
    
    if [[ ! -f "$BASE_PATH/package.json" ]]; then
        log_error "package.json not found in: $BASE_PATH"
        exit 1
    fi
    
    log_success "Script paths initialized successfully"
}

# Enhanced Node.js installation with version checking
install_node() {
    log_info "Checking Node.js installation..."
    
    local node_version=""
    local npm_version=""
    
    if command -v node >/dev/null 2>&1; then
        node_version=$(node --version 2>/dev/null | sed 's/v//' || echo "0")
        log_info "Found Node.js version: $node_version"
        
        # Check if version meets minimum requirement
        if version_compare "$node_version" "$MIN_NODE_VERSION"; then
            log_success "Node.js version meets requirements"
            
            # Check npm
            if command -v npm >/dev/null 2>&1; then
                npm_version=$(npm --version 2>/dev/null || echo "unknown")
                log_success "Found npm version: $npm_version"
                return 0
            else
                log_error "npm not found but Node.js is installed"
                exit 1
            fi
        else
            log_warning "Node.js version $node_version is below minimum required version $MIN_NODE_VERSION"
        fi
    fi
    
    log_info "Installing Node.js $MIN_NODE_VERSION..."
    
    # Detect package manager and install
    if command -v yum >/dev/null 2>&1; then
        install_node_rpm
    elif command -v apt-get >/dev/null 2>&1; then
        install_node_deb  
    elif command -v dnf >/dev/null 2>&1; then
        install_node_dnf
    else
        log_error "Unsupported package manager. Please install Node.js v${MIN_NODE_VERSION}+ manually"
        log_info "Visit: https://nodejs.org/en/download/"
        exit 1
    fi
    
    # Verify installation
    if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
        log_error "Node.js installation failed"
        exit 1
    fi
    
    node_version=$(node --version | sed 's/v//')
    log_success "Node.js $node_version installed successfully"
}

# Version comparison function
version_compare() {
    local version1=$1
    local min_version=$2
    
    # Convert versions to comparable integers
    local v1_major v1_minor v1_patch
    local v2_major v2_minor v2_patch
    
    IFS='.' read -r v1_major v1_minor v1_patch <<< "$version1"
    IFS='.' read -r v2_major v2_minor v2_patch <<< "$min_version"
    
    # Set defaults for missing parts
    v1_minor=${v1_minor:-0}
    v1_patch=${v1_patch:-0}
    v2_minor=${v2_minor:-0}
    v2_patch=${v2_patch:-0}
    
    # Compare versions
    if [[ $v1_major -gt $v2_major ]]; then
        return 0
    elif [[ $v1_major -eq $v2_major ]]; then
        if [[ $v1_minor -gt $v2_minor ]]; then
            return 0
        elif [[ $v1_minor -eq $v2_minor ]] && [[ $v1_patch -ge $v2_patch ]]; then
            return 0
        fi
    fi
    
    return 1
}

# RPM-based Node.js installation (RHEL/CentOS/Fedora)
install_node_rpm() {
    log_info "Installing Node.js via RPM (yum)..."
    
    if ! curl -fsSL "https://rpm.nodesource.com/setup_${MIN_NODE_VERSION}.x" | bash -; then
        log_error "Failed to add NodeSource repository"
        exit 1
    fi
    
    if ! yum install -y nodejs; then
        log_error "Failed to install Node.js using yum"
        exit 1
    fi
}

# DNF-based Node.js installation (newer Fedora)
install_node_dnf() {
    log_info "Installing Node.js via DNF..."
    
    if ! curl -fsSL "https://rpm.nodesource.com/setup_${MIN_NODE_VERSION}.x" | bash -; then
        log_error "Failed to add NodeSource repository"
        exit 1
    fi
    
    if ! dnf install -y nodejs npm; then
        log_error "Failed to install Node.js using dnf"
        exit 1
    fi
}

# DEB-based Node.js installation (Ubuntu/Debian)
install_node_deb() {
    log_info "Installing Node.js via APT..."
    
    if ! curl -fsSL "https://deb.nodesource.com/setup_${MIN_NODE_VERSION}.x" | bash -; then
        log_error "Failed to add NodeSource repository"
        exit 1
    fi
    
    if ! apt-get update -qq; then
        log_error "Failed to update package list"
        exit 1
    fi
    
    if ! apt-get install -y nodejs; then
        log_error "Failed to install Node.js using apt-get"
        exit 1
    fi
}

# Enhanced dependency installation with validation
install_dependencies() {
    log_info "Installing Node.js dependencies..."
    
    cd "$BASE_PATH" || {
        log_error "Failed to change to base path: $BASE_PATH"
        exit 1
    }
    
    # Check package.json exists and is valid
    if ! node -e "JSON.parse(require('fs').readFileSync('package.json', 'utf8'))" 2>/dev/null; then
        log_error "Invalid package.json file"
        exit 1
    fi
    
    # Choose installation method based on available files
    local install_cmd=""
    if [[ -f "package-lock.json" ]]; then
        log_info "Using npm ci for consistent dependency installation..."
        install_cmd="npm ci --omit=dev --silent --no-progress --no-audit --no-fund"
    else
        log_warning "package-lock.json not found, using npm install..."
        install_cmd="npm install --omit=dev --silent --no-progress --no-audit --no-fund"
    fi
    
    # Install with timeout and retry logic
    local max_attempts=3
    local attempt=1
    
    while [[ $attempt -le $max_attempts ]]; do
        log_info "Installation attempt $attempt of $max_attempts..."
        
        if timeout 300 $install_cmd; then
            log_success "Dependencies installed successfully"
            break
        else
            if [[ $attempt -eq $max_attempts ]]; then
                log_error "Failed to install dependencies after $max_attempts attempts"
                exit 1
            else
                log_warning "Installation attempt $attempt failed, retrying..."
                ((attempt++))
                sleep 5
            fi
        fi
    done
    
    # Verify critical dependencies
    if [[ ! -d "node_modules" ]]; then
        log_error "node_modules directory not created"
        exit 1
    fi
    
    cd - >/dev/null || true
}

# Enhanced cleanup with better error handling
cleanup_old_versions() {
    log_info "Running enhanced cleanup of old versions..."
    
    # Use the comprehensive cleanup function instead of basic cleanup
    comprehensive_cleanup
    
    log_success "Enhanced cleanup completed"
}

# Enhanced wrapper script creation with validation
create_wrapper_script() {
    log_info "Creating wrapper script..."
    
    # Ensure install directory exists with proper permissions
    if ! mkdir -p "$INSTALL_DIR"; then
        log_error "Failed to create install directory: $INSTALL_DIR"
        exit 1
    fi
    
    # Create wrapper script with enhanced error handling
    cat > "$WRAPPER_SCRIPT_PATH" <<EOF
#!/bin/bash
# LSF-WebManage TUI Wrapper Script
# Generated by install script on $(date)

# Exit on any error
set -e

# Check if CLI script exists
if [[ ! -f "$CLI_PATH" ]]; then
    echo "ERROR: CLI script not found at $CLI_PATH" >&2
    echo "Please reinstall LSF-WebManage TUI" >&2
    exit 1
fi

# Check if Node.js is available
if ! command -v node >/dev/null 2>&1; then
    echo "ERROR: Node.js not found in PATH" >&2
    echo "Please ensure Node.js is installed and in PATH" >&2
    exit 1
fi

# Execute the Node.js CLI script with all arguments
exec node "$CLI_PATH" "\$@"
EOF

    # Validate wrapper script was created
    if [[ ! -f "$WRAPPER_SCRIPT_PATH" ]]; then
        log_error "Failed to create wrapper script"
        exit 1
    fi
    
    log_success "Wrapper script created successfully"
}

# Enhanced permissions setup with better validation
setup_permissions() {
    log_info "Setting up permissions..."
    
    # Set wrapper script permissions
    if ! chmod 755 "$WRAPPER_SCRIPT_PATH"; then
        log_error "Failed to set permissions on wrapper script"
        exit 1
    fi
    
    if ! chown root:root "$WRAPPER_SCRIPT_PATH"; then
        log_error "Failed to set ownership on wrapper script"
        exit 1
    fi
    
    # Set CLI script permissions
    if ! chmod 750 "$CLI_PATH"; then
        log_error "Failed to set permissions on CLI script"
        exit 1
    fi
    
    if ! chown root:root "$CLI_PATH"; then
        log_error "Failed to set ownership on CLI script"
        exit 1
    fi
    
    # Enhanced ACL setup with better error handling
    if [[ -n "$ALLOWED_GROUPS" ]]; then
        log_info "Setting up group permissions for specified groups..."
        
        # Check if setfacl is available
        if ! command -v setfacl >/dev/null 2>&1; then
            log_warning "setfacl command not available - cannot set group-specific permissions"
            log_info "Consider installing ACL tools: yum install acl OR apt-get install acl"
            log_info "Continuing with standard permissions (only root can execute CLI directly)"
        else
            # Check if filesystem supports ACLs
            local fs_supports_acl=false
            if setfacl -m "u:root:rwx" "$CLI_PATH" 2>/dev/null && setfacl -x "u:root" "$CLI_PATH" 2>/dev/null; then
                fs_supports_acl=true
            fi
            
            if [[ $fs_supports_acl == false ]]; then
                log_warning "Filesystem does not support ACLs or ACLs are not enabled"
                log_info "ACLs may not be enabled on this filesystem. Continuing with standard permissions."
            else
                # Proceed with ACL setup
                local acl_success=false
                IFS=',' read -ra GROUPS <<< "$ALLOWED_GROUPS"
                
                for group in "${GROUPS[@]}"; do
                    group=$(echo "$group" | xargs) # Trim whitespace
                    
                    # Check if group exists
                    if ! getent group "$group" >/dev/null 2>&1; then
                        log_warning "Group '$group' does not exist, skipping ACL setup for this group"
                        continue
                    fi
                    
                    # Try to set ACL with better error handling
                    if setfacl -m "g:$group:rx" "$CLI_PATH" 2>/dev/null; then
                        log_success "ACL permissions set for group: $group"
                        acl_success=true
                    else
                        log_warning "Failed to set ACL for group '$group' - this may be due to filesystem limitations"
                        # Don't exit here, just log the warning and continue
                    fi
                done
                
                if [[ $acl_success == false ]]; then
                    log_warning "No ACLs were set successfully"
                    log_info "Users in specified groups may need to use the wrapper script instead of direct CLI access"
                else
                    log_success "ACL permissions configured successfully for available groups"
                fi
            fi
        fi
    fi
    
    # Verify final permissions
    log_info "Verifying final permissions..."
    
    if [[ ! -x "$WRAPPER_SCRIPT_PATH" ]]; then
        log_error "Wrapper script is not executable after permission setup"
        exit 1
    fi
    
    if [[ ! -r "$CLI_PATH" ]]; then
        log_error "CLI script is not readable after permission setup"
        exit 1
    fi
    
    # Show final permission status
    log_info "Final permission status:"
    log_info "  Wrapper script: $(ls -la "$WRAPPER_SCRIPT_PATH" | awk '{print $1, $3, $4}')"
    log_info "  CLI script: $(ls -la "$CLI_PATH" | awk '{print $1, $3, $4}')"
    
    # Check for ACLs if setfacl is available
    if command -v getfacl >/dev/null 2>&1; then
        local acl_info
        acl_info=$(getfacl "$CLI_PATH" 2>/dev/null | grep -E "^group:" | head -3)
        if [[ -n "$acl_info" ]]; then
            log_info "  ACL entries: $acl_info"
        fi
    fi
    
    log_success "Permissions configured successfully"
}

# Enhanced PATH setup with validation
setup_path() {
    log_info "Setting up PATH configuration..."
    
    # Create profile script with enhanced logic
    cat > "$PROFILE_SCRIPT" <<EOF
# LSF-WebManage TUI PATH configuration
# Generated by install script on $(date)

# Add $INSTALL_DIR to PATH if not already present
if [[ -d "$INSTALL_DIR" ]]; then
    case ":\${PATH}:" in
        *":$INSTALL_DIR:"*) ;;
        *) export PATH="$INSTALL_DIR:\${PATH}" ;;
    esac
fi
EOF

    if ! chmod 644 "$PROFILE_SCRIPT"; then
        log_error "Failed to set permissions on profile script"
        exit 1
    fi
    
    if [[ -f "$PROFILE_SCRIPT" ]]; then
        log_success "PATH configuration created successfully"
    else
        log_error "Failed to create PATH configuration"
        exit 1
    fi
}

# Enhanced completion setup with better command definitions
setup_completion() {
    log_info "Setting up bash completion..."
    
    cat > "$COMPLETION_SCRIPT" <<EOF
# LSF-WebManage TUI Bash Completion
# Generated by install script on $(date)

_manage_completion() {
    local cur prev opts base_opts
    COMPREPLY=()
    cur="\${COMP_WORDS[COMP_CWORD]}"
    prev="\${COMP_WORDS[COMP_CWORD-1]}"
    
    # Base commands available
    base_opts="check open-hosts close-hosts monitor list-closed check-availability interactive help --help --version --debug --config --format"
    
    # Context-sensitive completion
    case "\${prev}" in
        check)
            opts="host closed status"
            ;;
        open-hosts|close-hosts|monitor)
            # Could add hostname completion here if available
            opts=""
            ;;
        --config)
            # File completion for config files
            COMPREPLY=( \$(compgen -f -X '!*.json' -- \${cur}) )
            return 0
            ;;
        --format)
            opts="text json table"
            ;;
        --sort)
            opts="name jobs hostname"
            ;;
        *)
            opts="\${base_opts}"
            ;;
    esac
    
    COMPREPLY=( \$(compgen -W "\${opts}" -- \${cur}) )
    return 0
}

# Register completion for the manage command
complete -F _manage_completion $MANAGE_COMMAND_NAME
EOF

    if ! chmod 644 "$COMPLETION_SCRIPT"; then
        log_error "Failed to set permissions on completion script"
        exit 1
    fi
    
    log_success "Bash completion configured successfully"
}

# Enhanced configuration creation with validation
create_config() {
    log_info "Creating configuration..."
    
    if ! mkdir -p "$CONFIG_DIR"; then
        log_error "Failed to create config directory: $CONFIG_DIR"
        exit 1
    fi
    
    if [[ -f "$CONFIG_FILE" ]]; then
        log_info "Configuration file already exists, preserving current settings"
        
        # Validate existing config
        if ! node -e "JSON.parse(require('fs').readFileSync('$CONFIG_FILE', 'utf8'))" 2>/dev/null; then
            log_warning "Existing config file appears to be invalid JSON"
            local backup_config="${CONFIG_FILE}.backup.$(date +%Y%m%d_%H%M%S)"
            cp "$CONFIG_FILE" "$backup_config"
            log_info "Backed up invalid config to: $backup_config"
            create_default_config
        fi
    else
        create_default_config
    fi
    
    log_success "Configuration setup completed"
}

# Create default configuration file
create_default_config() {
    log_info "Creating default configuration file..."
    
    (umask 077 && cat > "$CONFIG_FILE") <<EOF
{
  "apiEndpoint": "http://localhost:3001/api/execute",
  "logFile": "/opt/lsf-webmanage/logs/manage.log",
  "certificatePath": "",
  "refreshInterval": 5000,
  "format": "text",
  "colors": true,
  "debug": false,
  "rejectUnauthorized": true,
  "clientType": "tui"
}
EOF

    if ! chmod 644 "$CONFIG_FILE"; then
        log_error "Failed to set permissions on config file"
        exit 1
    fi
    
    if ! chown root:root "$CONFIG_FILE"; then
        log_error "Failed to set ownership on config file"
        exit 1
    fi
}

# Comprehensive installation verification
verify_installation() {
    log_info "Verifying installation..."
    
    local verification_failed=false
    
    # Check wrapper script
    if [[ ! -x "$WRAPPER_SCRIPT_PATH" ]]; then
        log_error "Wrapper script is not executable: $WRAPPER_SCRIPT_PATH"
        verification_failed=true
    fi
    
    # Check CLI script
    if [[ ! -f "$CLI_PATH" ]]; then
        log_error "CLI script does not exist: $CLI_PATH"
        verification_failed=true
    fi
    
    # Check configuration
    if [[ ! -f "$CONFIG_FILE" ]]; then
        log_error "Configuration file does not exist: $CONFIG_FILE"
        verification_failed=true
    fi
    
    # Test Node.js and dependencies
    if ! node -e "console.log('Node.js test successful')" >/dev/null 2>&1; then
        log_error "Node.js test failed"
        verification_failed=true
    fi
    
    # Test CLI script execution
    log_info "Testing CLI script execution..."
    if cd "$BASE_PATH" && timeout 10 node "$CLI_PATH" --version >/dev/null 2>&1; then
        log_success "CLI script test passed"
    else
        log_error "CLI script test failed"
        verification_failed=true
    fi
    cd - >/dev/null || true
    
    # Check command availability in current session
    hash -r  # Clear command cache
    
    if command -v "$MANAGE_COMMAND_NAME" >/dev/null 2>&1; then
        log_success "Command '$MANAGE_COMMAND_NAME' is available in PATH"
    else
        log_warning "Command '$MANAGE_COMMAND_NAME' not found in current session PATH"
        log_info "This is normal for first-time installation"
        log_info "To use the command immediately, run: source $PROFILE_SCRIPT"
        log_info "Or log out and log back in"
    fi
    
    if [[ $verification_failed == true ]]; then
        log_error "Installation verification failed"
        exit 1
    fi
    
    log_success "Installation verification completed successfully"
}

# Display post-installation information
show_post_install_info() {
    echo
    log_success "LSF-WebManage TUI installation completed successfully!"
    echo
    log_info "Installation Details:"
    echo "  • Command: $MANAGE_COMMAND_NAME"
    echo "  • Location: $WRAPPER_SCRIPT_PATH"
    echo "  • Config: $CONFIG_FILE"
    echo "  • Backup: $BACKUP_DIR"
    echo
    log_info "Usage:"
    echo "  • Interactive mode: $MANAGE_COMMAND_NAME"
    echo "  • Command line: $MANAGE_COMMAND_NAME --help"
    echo "  • Get version: $MANAGE_COMMAND_NAME --version"
    echo
    log_info "To start using the command in this session:"
    echo "  source $PROFILE_SCRIPT"
    echo
    log_info "For troubleshooting, enable debug mode:"
    echo "  $MANAGE_COMMAND_NAME --debug"
    echo
    log_info "To completely remove this installation:"
    echo "  sudo $0 --cleanup-only"
    echo
}

# Main installation function with comprehensive error handling
main() {
    # Parse command line arguments first
    parse_arguments "$@"
    
    # Handle cleanup-only mode
    if [[ $CLEANUP_ONLY == true ]]; then
        if [[ $EUID -ne 0 ]]; then
            log_error "Cleanup must be run as root (use sudo)"
            exit 1
        fi
        log_info "Running in cleanup-only mode..."
        echo
        
        # Ask for confirmation since this is destructive
        echo -e "${YELLOW}WARNING: This will completely remove all LSF-WebManage TUI installations.${NC}"
        echo "This includes:"
        echo "  • All executables and wrapper scripts"
        echo "  • All configuration files and directories"
        echo "  • All PATH modifications and shell completions"
        echo "  • All log files and backup directories"
        echo "  • NPM global packages and service files"
        echo
        read -p "Are you sure you want to continue? (y/N): " -n 1 -r
        echo
        
        if [[ ! $REPLY =~ ^[Yy]$ ]]; then
            log_info "Cleanup cancelled by user"
            exit 0
        fi
        
        # Run comprehensive cleanup
        comprehensive_cleanup
        
        log_success "Cleanup completed successfully!"
        log_info "All LSF-WebManage TUI installations have been removed"
        exit 0
    fi
    
    # Normal installation mode
    log_info "Starting LSF-WebManage TUI installation..."
    log_info "Installation process will be logged with timestamps"
    echo
    
    # Pre-installation steps
    acquire_lock
    check_system_requirements
    initialize_paths
    
    # Back up the existing configuration before cleaning up legacy installs
    log_info "Phase 1: Backing up existing configuration"
    create_backup
    echo

    log_info "Phase 2: Comprehensive cleanup of old installations"
    comprehensive_cleanup
    
    # Core installation steps
    log_info "Phase 3: Installing Node.js and dependencies"
    install_node
    install_dependencies
    echo
    
    # Configuration and setup
    log_info "Phase 4: Setting up LSF-WebManage TUI"
    create_wrapper_script
    setup_permissions
    setup_path
    setup_completion
    create_config
    echo
    
    # Post-installation verification
    log_info "Phase 5: Verifying installation"
    verify_installation
    show_post_install_info
    
    # Mark installation as successful (no rollback needed)
    ROLLBACK_NEEDED=false
    
    log_success "Installation completed successfully at $(date)"
}

# Run main function with all error handling in place
main "$@"
