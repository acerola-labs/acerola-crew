import { describe, expect, it } from 'vitest';
import { describeCodexTool } from './describe.util';

describe('describeCodexTool: what the character is doing in each Codex tool call', () => {
  it('shell aliases are a Bash call', () => {
    for (const name of ['shell', 'shell_command', 'local_shell', 'exec_command', 'container.exec']) {
      expect(describeCodexTool(name, { cmd: 'ls' }).tool).toBe('Bash');
    }
  });

  it('apply_patch: a new file is a Write, the others an Edit, several files go in the detail', () => {
    const add = describeCodexTool('apply_patch', { input: '*** Begin Patch\n*** Add File: a.ts\n+x\n*** End Patch' });
    expect(add.tool).toBe('Write');
    const two = describeCodexTool('apply_patch', { command: '*** Update File: a.ts\n*** Delete File: b.ts' });
    expect(two.tool).toBe('Edit');
    expect(two.desc.detail).toBe('a.ts, b.ts');
    expect(describeCodexTool('apply_patch', {}).tool).toBe('Edit');
  });

  it('the namespace qualifies the name: MCP tools and web.run', () => {
    expect(describeCodexTool('search', {}, 'mcp__server__').tool).toBe('mcp__server__search');
    expect(describeCodexTool('run', { search_query: [{ q: 'cats' }] }, 'web').tool).toBe('WebSearch');
    expect(describeCodexTool('run', { open: [{ url: 'https://example.test' }] }, 'web').tool).toBe('WebFetch');
  });

  it('fixed activities keep the normalized tool name', () => {
    expect(describeCodexTool('wait_agent', {})).toMatchObject({ tool: 'wait_agent', desc: { kind: 'delegate' } });
    expect(describeCodexTool('send_input', {})).toMatchObject({ tool: 'send_input', desc: { kind: 'communicate' } });
    expect(describeCodexTool('sleep', {}, 'clock')).toMatchObject({ tool: 'clock.sleep', desc: { kind: 'wait' } });
  });

  it('send_message: the label depends on the target and on the sender path', () => {
    const label = (target: unknown, agentPath?: string) =>
      describeCodexTool('send_message', { target }, undefined, { agentPath }).desc.text;
    const main = label('/root');
    const sub = label('worker');
    expect(label('/root/a/b', '/root/a')).toBe(sub);
    expect(label(undefined, '/root')).toBe(sub);
    expect(label('/root/a', '/root/a/b')).not.toBe(main);
    expect(label('/other', '/root/a')).toBe(label(undefined, undefined));
  });

  it('an unknown name goes to describeTool with the masked input', () => {
    expect(describeCodexTool('constructor', {}).tool).toBe('constructor');
  });
});
