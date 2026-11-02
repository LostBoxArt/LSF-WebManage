import { describe, expect, it } from 'vitest';
import {
  ACTIONS,
  extractActionFromCommand,
  getActionColor,
  getActionDescription,
  getActionEmoji,
  isStateModifyingAction
} from '../../src/server/utils/actions.js';

describe('server actions utils', () => {
  it('exposes action metadata for key operations', () => {
    expect(ACTIONS.open_hosts.description).toBe('Host(s) Opened');
    expect(ACTIONS.close_hosts.isImportant).toBe(true);
  });

  it('extracts action name from command strings', () => {
    expect(extractActionFromCommand('monitor_host node001 "admin" "reason"')).toBe('monitor_host');
    expect(extractActionFromCommand(' check_closed_hosts --sort jobs ')).toBe('check_closed_hosts');
  });

  it('correctly marks state-modifying actions', () => {
    expect(isStateModifyingAction('open_hosts')).toBe(true);
    expect(isStateModifyingAction('check_host')).toBe(false);
  });

  it('resolves fallback action presentation values', () => {
    expect(getActionDescription('unknown_action')).toBe('unknown_action');
    expect(getActionEmoji('unknown_action', false)).toBe(':information_source:');
    expect(getActionColor('unknown_action', false)).toBe(ACTIONS.ERROR.color);
    expect(getActionEmoji('anything', true)).toBe(ACTIONS.ERROR.emoji);
  });
});
