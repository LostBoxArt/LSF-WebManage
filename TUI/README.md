# LSF-WebManage CLI Tool

A modern command-line interface for HPC infrastructure management with **unified architecture** that shares the same robust command processing as the Web GUI.

## Features

- **Unified Architecture**: Uses the same modern API endpoints and command service as the Web GUI
- **Structured Commands**: Automatic conversion of open/close/monitor host commands to modern structured format
- **Interactive TUI Mode**: Menu-driven interface with real-time feedback
- **Direct Command-Line Operation**: Full CLI support for scripting and automation
- **Consistent Behavior**: Identical error handling and logging as Web GUI
- **Real-time Command Execution Feedback**: Live status updates during command execution
- **Configurable Output Formats**: Support for text, JSON, and table formats
- **Bash Command Completion**: Auto-completion for command-line usage
- **Color-coded Output**: Enhanced visual feedback with configurable colors
- **Debug Mode**: Comprehensive logging for troubleshooting

## Core Functions

### Host Management
- **Open/Close Hosts**: Modern structured commands with proper user attribution
- **Monitor Host**: Track hosts until jobs complete with optional Tower reboot
- **Check Host Status**: Query individual host details
- **List Closed Hosts**: View all currently closed hosts with sorting options
- **Check All Hosts**: View status table of all hosts
- **Check Unavailable Hosts**: Identify hosts that are currently unavailable

### System Status
- **GPU Status**: Check GPU availability across the cluster
- **Job Queue**: View running jobs by user or all users
- **Host Monitoring Service**: Start/stop/check cluster-wide availability monitoring

### GPFS Management
- **GPFS Health**: Check filesystem health
- **GPFS Events**: Resolve events and manage GPFS

### Reports & Analytics
- **Weekly Reports**: Usage statistics by week
- **Monthly Reports**: Usage statistics by month
- **Generate Reports**: Create new usage data snapshots

## Modern Command Processing

The TUI uses **two command formats** for optimal compatibility:

### Structured Commands (Recommended)
- `open_hosts`, `close_hosts`, and `monitor_host` are automatically converted to structured format
- Uses the same reliable command service as the Web GUI  
- Provides better error handling and logging

### Legacy String Commands
- `check_*` and some GPFS compatibility commands still use string format
- Maintains compatibility while using modern API routing
- Same behavior as Web GUI for consistency

## Installation

1. Run the install script as root:

```bash
sudo ./install.sh
```

The installer will:

- Install Node.js if not present
- Install required dependencies  
- Set up command completion
- Create necessary symlinks
- Configure proper permissions

## Usage

### Interactive Mode

```bash
manage
# or
manage -i
# or  
manage interactive
```

**Available Interactive Options:**
- **Check Host Status**: Query individual host information
- **List Closed Hosts**: View closed hosts with sorting options
- **Open Hosts**: Open hosts using structured commands (modern)
- **Close Hosts**: Close hosts using structured commands (modern)  
- **Monitor Host**: Monitor host activities with reason tracking
- **Check Unavailable Hosts**: Find unavailable hosts across cluster

### Command Line Mode

**Host Management:**
```bash
# Open hosts (uses modern structured format)
manage open-hosts node001 --user "admin"
manage open-hosts "node[1-5]" --user "Admin Team"

# Close hosts (uses modern structured format)
manage close-hosts node001 --user "admin" --reason "Maintenance"
manage close-hosts "node[1-3]" --user "Admin" --reason "GPU replacement"

# Monitor host (basic monitoring, no reboot)
manage monitor-host node001 --user "admin" --reason "Performance testing"

# Monitor with automatic reboot when jobs finish
manage monitor-host node001 node002 --user "admin" --reason "Linger user" --reboot
```

**Status Checking:**
```bash
# Check GPU status
manage check-gpu
manage gpu  # alias

# Check jobs
manage check-jobs           # All users
manage check-jobs john      # Specific user
manage jobs                 # alias

# Check individual host
manage check-host node001

# Check all hosts
manage check-hosts
manage check-hosts --sort status
manage hosts  # alias

# List closed hosts
manage list-closed --sort hostname
manage list-closed --sort jobs
manage lc  # alias

# Check unavailable hosts
manage check-availability
manage cu  # alias
```

**GPFS Management:**
```bash
# Show GPFS health
manage gpfs show_health

# Start GPFS
manage gpfs start_gpfs

# Resolve GPFS event
manage gpfs resolve_event --event 12345
```

**Host Availability Monitoring Service:**
```bash
# Start monitoring service
manage monitoring start --interval 15

# Stop monitoring service
manage monitoring stop

# Check monitoring status
manage monitoring status
```

**Reports:**
```bash
# Weekly report (current week)
manage reports weekly

# Weekly report (specific week)
manage reports weekly 2025-W42

# Monthly report (current month)
manage reports monthly

# Monthly report (specific month)
manage reports monthly 2025-10

# List available reports
manage reports list

# Generate new report data
manage reports generate
```

### Advanced Options

- `-i, --interactive` - Run in interactive mode
- `-c, --config <path>` - Use custom config file  
- `-f, --format <format>` - Output format (json, table, text)
- `--debug` - Enable debug output with command conversion details
- `-h, --help` - Show help
- `-v, --version` - Show version

## Configuration

Defaults live in `src/config.js`; override them with `-c/--config` or `~/.lsf-webmanage.json`. You can specify a custom config file using the `-c` option.

**Example configuration:**

```json
{
  "apiEndpoint": "http://localhost:3001/api/execute",
  "logFile": "", 
  "certificatePath": "",
  "refreshInterval": 5000,
  "format": "text",
  "colors": true,
  "debug": true,
  "rejectUnauthorized": false
}
```

**Configuration Options:**
- `apiEndpoint`: Server API endpoint (same as Web GUI)
- `logFile`: Local log file for debug information
- `certificatePath`: SSL certificate for HTTPS endpoints
- `debug`: Enable detailed logging including command conversion
- `rejectUnauthorized`: SSL certificate validation (leave true; set false only for self-signed test hosts)

## Architecture Overview

```mermaid
graph TD
    TUI[TUI Client] --> Executor[TUI Executor]
    WebGUI[Web GUI] --> |Same API| ModernAPI[/api/execute]
    
    Executor --> |Auto-converts open/close/monitor<br/>to structured format| ModernAPI
    Executor --> |Passes compatibility commands as strings| ModernAPI
    
    ModernAPI --> CommandService[Command Service]
    CommandService --> LSF[LSF Commands<br/>badmin, bhosts, bjobs]
    
    LSF --> Results[Consistent Results]
    Results --> TUI
    Results --> WebGUI
```

## Security

- **Token Authentication**: sends `X-Client-Token: <TUI_CLIENT_TOKEN>`; set the same value on the server
- **User Attribution**: All actions properly attributed to the executing user
- **Permission Validation**: Identical permission checks as Web GUI
- **Comprehensive Logging**: All actions logged for accountability
- **Certificate-based API Authentication**: Secure HTTPS communication
- **Group-based Access Control**: Integration with system group permissions

## Troubleshooting

### Command Execution Issues

**"Command not found" errors (RESOLVED):**
- ✅ **Fixed**: The unified architecture eliminated this issue
- All commands now use proper modern API routing
- No more missing bash script dependencies

### Connection Issues

**API Connection Problems:**
```bash
# Check API endpoint in config
node bin/manage-cli.js --help

# Test with debug mode
manage --debug list-closed
```

**SSL Certificate Issues:**
```bash
# For internal servers, disable SSL verification
# For a self-signed test host only (do not use in production):
# echo '{"rejectUnauthorized": false}' > ~/.lsf-webmanage.json
# Prefer configuring a CA bundle instead:
# echo '{"certificatePath": "/path/to/ca.pem"}' > ~/.lsf-webmanage.json
```

### Permission Issues

**Permission denied:**
- Verify you are in the correct group (webmanage)
- Check authentication with the server
- Ensure proper LSF permissions for the requested operation

**File access issues:**
```bash
# Check file permissions
ls -la /usr/local/sbin/manage
ls -la /path/to/TUI/

# Fix ownership if needed (as root)
chown -R webmanage:webmanage /path/to/TUI/
```

### Debug Mode

Enable comprehensive debugging:

```bash
# Enable debug in config
manage --debug interactive

# Or set in config file
{
  "debug": true
}
```

**Debug output includes:**
- Command format conversion (legacy → structured)
- API request/response details
- SSL certificate validation status  
- Error stack traces
- Command execution timing

### Installation Issues

**Node.js errors:**
```bash
# Verify Node.js installation
node --version
npm --version

# Reinstall dependencies
cd /path/to/TUI && npm install

# Check for global installation
which manage
```

**PATH issues:**
```bash
# Ensure /usr/local/sbin is in PATH
echo $PATH | grep /usr/local/sbin

# Add to PATH if missing
echo 'export PATH=/usr/local/sbin:$PATH' >> ~/.bashrc
source ~/.bashrc
```

## Development

### Command Architecture

When adding new commands:

1. **Choose Format**: 
   - Structured (preferred) for state-changing operations
   - String format for read-only operations

2. **Update Executor**: Add conversion logic in `TUI/src/executor.js` if using structured format

3. **Test Both Clients**: Ensure TUI and Web GUI behave identically

### Benefits of Unified Architecture

- ✅ **Consistency**: Identical behavior across TUI and Web GUI
- ✅ **Reliability**: Uses the same tested command service
- ✅ **Maintainability**: Single codebase for command processing
- ✅ **Error Handling**: Robust error handling and logging
- ✅ **Future-proof**: Easy to extend with new structured commands

## Version History

### Latest Version
- ✅ **Unified Architecture**: TUI and Web GUI use identical command processing
- ✅ **Structured Commands**: Modern format for open_hosts/close_hosts/monitor_host
- ✅ **Bug Fixes**: Resolved prior monitor_host parsing issues by moving primary flows to structured payloads
- ✅ **Enhanced Debugging**: Comprehensive logging and error handling
- ✅ **Improved Documentation**: Updated to reflect current architecture

### Migration Notes
- **No breaking changes**: All existing commands work identically
- **Improved reliability**: Commands now use the same infrastructure as Web GUI
- **Better error messages**: More detailed and actionable error information
