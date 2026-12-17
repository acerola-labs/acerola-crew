import { describe, expect, it } from 'vitest';
import { toolView } from './tool-view.util';

describe('toolView: title and arguments of a tool call', () => {
  it('Bash: the command in the title and as the input', () => {
    expect(toolView('Bash', { command: 'npm test' })).toEqual({ title: 'Bash(npm test)', input: 'npm test', inputKind: 'command' });
  });

  it('Read: the path relative to the working directory, nothing else to show', () => {
    expect(toolView('Read', { file_path: '/work/app/src/a.ts' }, '/work/app')).toEqual({ title: 'Read(src/a.ts)' });
  });

  it('Edit: the change as a "- old" / "+ new" diff', () => {
    expect(toolView('Edit', { file_path: '/w/a.ts', old_string: 'a', new_string: 'b' }, '/w')).toEqual({
      title: 'Edit(a.ts)',
      input: '- a\n+ b',
      inputKind: 'diff',
    });
  });

  it('MultiEdit: the edits separated by @@', () => {
    const view = toolView(
      'MultiEdit',
      {
        file_path: '/w/a.ts',
        edits: [
          { old_string: 'a', new_string: 'b' },
          { old_string: 'c', new_string: 'd' },
        ],
      },
      '/w',
    );
    expect(view.input).toBe('- a\n+ b\n@@\n- c\n+ d');
  });

  it('Agent and Task: "type: description" in the title, the prompt as the input', () => {
    const view = toolView('Task', { subagent_type: 'explorer', description: 'find it', prompt: 'look for x' });
    expect(view).toEqual({ title: 'Task(explorer: find it)', input: 'look for x', inputKind: 'text' });
  });

  it('mcp__ tools: the server (without the claude_ai_ prefix) and the tool name', () => {
    expect(toolView('mcp__claude_ai_Notion__notion-search', {}).title).toBe('Notion - notion-search (MCP)');
  });

  it('a tool with no builder: the first text argument in the title and the rest as JSON', () => {
    expect(toolView('Custom', { name: 'x', count: 2 })).toEqual({ title: 'Custom(x)', input: '{\n  "count": 2\n}', inputKind: 'json' });
  });

  it('a name that is a property of Object does not hit the prototype', () => {
    expect(toolView('constructor', { name: 'x' }).title).toBe('constructor(x)');
  });
});
