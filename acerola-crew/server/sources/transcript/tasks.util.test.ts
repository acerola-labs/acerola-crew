import { describe, expect, it } from 'vitest';
import type { TaskItem } from '../../../shared/types.type';
import { applyTaskOp, position, positions, todosToTasks } from './tasks.util';

const list = (): TaskItem[] => [
  { id: 'a', title: 'one', status: 'completed' },
  { id: 'b', title: 'two', status: 'in_progress' },
  { id: 'c', title: 'three', status: 'pending' },
];

describe('applyTaskOp', () => {
  it('replace copies the given tasks', () => {
    const given = list();
    const out = applyTaskOp([], { op: 'replace', tasks: given });
    expect(out).toEqual(given);
    expect(out[0]).not.toBe(given[0]);
  });

  it('create adds a pending task and replaces one with the same id', () => {
    const out = applyTaskOp(list(), { op: 'create', id: 'b', title: 'new', activeForm: 'doing' });
    expect(out.map((task) => task.id)).toEqual(['a', 'c', 'b']);
    expect(out[2]).toEqual({ id: 'b', title: 'new', status: 'pending', activeForm: 'doing' });
  });

  it('update changes only the given fields, deletes on "deleted" and ignores unknown ids', () => {
    expect(applyTaskOp(list(), { op: 'update', id: 'c', status: 'completed', title: 'x' })[2]).toEqual({
      id: 'c',
      title: 'x',
      status: 'completed',
    });
    expect(applyTaskOp(list(), { op: 'update', id: 'a', status: 'deleted' }).map((task) => task.id)).toEqual(['b', 'c']);
    const before = list();
    expect(applyTaskOp(before, { op: 'update', id: 'zzz', status: 'completed' })).toBe(before);
  });

  it('rename changes the id of one task', () => {
    expect(applyTaskOp(list(), { op: 'rename', from: 'c', to: 'd' }).map((task) => task.id)).toEqual(['a', 'b', 'd']);
  });

  it('advance completes the one in progress and starts the next pending', () => {
    expect(applyTaskOp(list(), { op: 'advance' }).map((task) => task.status)).toEqual(['completed', 'completed', 'in_progress']);
  });

  it('mark completes by position and starts by position, ignoring positions out of range', () => {
    const out = applyTaskOp(list(), { op: 'mark', done: [2, 9], start: 3 });
    expect(out.map((task) => task.status)).toEqual(['completed', 'completed', 'in_progress']);
  });

  it('finish closes only what was in progress', () => {
    expect(applyTaskOp(list(), { op: 'finish' }).map((task) => task.status)).toEqual(['completed', 'completed', 'pending']);
  });
});

describe('todosToTasks', () => {
  it('reads content, subject or title, with status and ids by position', () => {
    const out = todosToTasks([
      { content: 'first', status: 'in_progress', activeForm: 'doing first' },
      { subject: 'second', status: 'weird' },
      { title: 'third', id: 'x' },
      { content: '  ' },
      null,
      'text',
    ]);
    expect(out).toEqual([
      { id: '1', title: 'first', status: 'in_progress', activeForm: 'doing first' },
      { id: '2', title: 'second', status: 'pending' },
      { id: 'x', title: 'third', status: 'pending' },
    ]);
  });

  it('gives nothing for something that is not a list', () => {
    expect(todosToTasks('x')).toEqual([]);
  });
});

describe('position and positions', () => {
  it('accepts integers from 1 to 64 only', () => {
    expect([0, 1, 64, 65, 1.5, '2', undefined].map(position)).toEqual([undefined, 1, 64, undefined, undefined, undefined, undefined]);
  });

  it('keeps distinct valid positions in order', () => {
    expect(positions([3, 1, 3, 'x', 0, 2])).toEqual([3, 1, 2]);
    expect(positions('nope')).toEqual([]);
  });
});
