/**
 * Output formatter for different display formats
 */

const { table } = require('table');
const chalk = require('chalk');

/**
 * Format command output according to the specified format
 * @param {Object} data - Raw data from API
 * @param {string} format - Output format (text, json, table)
 * @returns {string} Formatted output string
 */
function formatOutput(data, format = 'text') {
  // Handle error response
  if (data.error) {
    return chalk.red(`Error: ${data.error}`);
  }

  const mode = format.toLowerCase();
  if (mode === 'json') return formatJson(data);

  // Direct API reads return structured data, unlike the command endpoint.
  if (data.availabilityMonitor && Array.isArray(data.sessions)) {
    const { active, interval, lastUnavailableCount } = data.availabilityMonitor;
    const state = active ? 'active, every ' + interval / 60000 + ' min' : 'stopped';
    return [
      'Availability: ' + state,
      'Unavailable hosts: ' + (lastUnavailableCount ?? 'unknown'),
      'Maintenance sessions: ' + data.sessions.length,
      ...data.sessions.map(s => s.host + '  ' + s.status + '  RUN ' + (s.jobCount ?? 'unknown'))
    ].join('\n');
  }
  if (Array.isArray(data) && mode === 'table' && data.length &&
      data.every(row => row && typeof row === 'object' && !Array.isArray(row))) {
    const fields = Object.keys(data[0]);
    if (fields.length && data.every(row => fields.every(key => typeof row[key] !== 'object' || row[key] === null))) {
      return table([fields, ...data.map(row => fields.map(key => row[key] ?? ''))]);
    }
  }
  const output = data.output ?? data.message;
  if (typeof output !== 'string') return formatJson(data);
  return mode === 'table' ? formatTable(output) : formatText(output);
}

/**
 * Format output as JSON
 * @param {Object} data - Data to format
 * @returns {string} JSON string
 */
function formatJson(data) {
  try {
    return JSON.stringify(data, null, 2);
  } catch (error) {
    return JSON.stringify({ error: 'Failed to format as JSON' });
  }
}

/**
 * Format output as plain text with optional highlighting
 * @param {string} output - Output text
 * @returns {string} Formatted text
 */
function formatText(output) {
  if (!output) return 'No output';
  
  // Apply some simple highlighting to common status messages
  return output
    .replace(/SUCCESS|OK|ONLINE|UP|ACTIVE/g, match => chalk.green(match))
    .replace(/WARNING|PENDING|DELAYED/g, match => chalk.yellow(match))
    .replace(/ERROR|FAILED|DOWN|OFFLINE|CLOSED/g, match => chalk.red(match));
}

/**
 * Format output as table when possible
 * @param {string} output - Output text
 * @returns {string} Table formatted output
 */
function formatTable(output) {
  if (!output) return 'No output';
  
  try {
    // Try to detect table-like data in output
    const lines = output.trim().split('\n');
    
    // Check if this looks like a table with at least a header and data row
    if (lines.length >= 2) {
      const separator = lines.find(line => /^[=\-+]+$/.test(line.trim()));
      
      // If there's a header and separator, or consistent spacing suggesting columns
      if (separator || isConsistentlySpaced(lines)) {
        // Extract potential column headers
        let headers = [];
        let dataRows = [];
        
        if (separator) {
          // Format with separator line
          const separatorIndex = lines.findIndex(line => /^[=\-+]+$/.test(line.trim()));
          headers = parseRow(lines[separatorIndex - 1]);
          dataRows = lines.slice(separatorIndex + 1).map(parseRow);
        } else {
          // Format with consistent spacing
          headers = parseRow(lines[0]);
          dataRows = lines.slice(1).map(parseRow);
        }
        
        // Only proceed if we have headers and data
        if (headers.length > 0 && dataRows.length > 0) {
          // Colorize headers
          const coloredHeaders = headers.map(header => chalk.cyan(header));
          
          // Build data for table with colored headers
          const tableData = [coloredHeaders, ...dataRows];
          
          // Generate table with nice formatting
          const tableConfig = {
            border: {
              topBody: '─',
              topJoin: '┬',
              topLeft: '┌',
              topRight: '┐',
              bottomBody: '─',
              bottomJoin: '┴',
              bottomLeft: '└',
              bottomRight: '┘',
              bodyLeft: '│',
              bodyRight: '│',
              bodyJoin: '│',
              joinBody: '─',
              joinLeft: '├',
              joinRight: '┤',
              joinJoin: '┼'
            },
            header: {
              alignment: 'center',
              content: ''
            }
          };
          
          return table(tableData, tableConfig);
        }
      }
    }
    
    // If we couldn't parse as table, fall back to text format
    return formatText(output);
  } catch (error) {
    // If table parsing fails, fall back to text
    return formatText(output);
  }
}

/**
 * Parse a string row into an array of cell values
 * @param {string} row - Row text
 * @returns {Array<string>} Array of cell values
 */
function parseRow(row) {
  if (!row || typeof row !== 'string') return [];
  
  // Try to split by consistent delimiter
  return row.trim().split(/\s{2,}|\t+/); 
}

/**
 * Check if lines appear to have consistent column spacing
 * @param {Array<string>} lines - Text lines
 * @returns {boolean} True if lines have consistent spacing pattern
 */
function isConsistentlySpaced(lines) {
  if (lines.length < 2) return false;
  
  // Get spacing pattern from first line
  const firstLine = lines[0];
  const spacePositions = [];
  let inSpace = false;
  
  for (let i = 0; i < firstLine.length; i++) {
    if (firstLine[i] === ' ' && !inSpace) {
      inSpace = true;
      spacePositions.push(i);
    } else if (firstLine[i] !== ' ' && inSpace) {
      inSpace = false;
    }
  }
  
  // Need multiple space groups to have columns
  if (spacePositions.length < 1) return false;
  
  // Check if at least 50% of lines have spaces at similar positions
  let matchingLines = 0;
  
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    let matches = 0;
    
    // For each expected space position, check if this line also has a space
    for (const pos of spacePositions) {
      if (pos < line.length && line[pos] === ' ') {
        matches++;
      }
    }
    
    // If most expected spaces match, count this as a matching line
    if (matches >= spacePositions.length * 0.7) {
      matchingLines++;
    }
  }
  
  // If 70% of lines match the pattern, consider it a table
  return matchingLines >= (lines.length - 1) * 0.7;
}

module.exports = {
  formatOutput
}; 