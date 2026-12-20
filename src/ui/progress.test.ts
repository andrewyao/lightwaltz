import { expect, it } from 'vitest';
import { loadProgress, parseProgress, saveProgress } from './progress';

const fresh = { role: 'leader', finished: [] };

it('keeps known progress and drops everything else', () => {
  expect(parseProgress('{"role":"follower","finished":["reverseTurn","firstChange","tango",3]}')).toEqual({ role: 'follower', finished: ['firstChange', 'reverseTurn'] });
  for (const raw of [null, '', '{oops', 'null', '7', '[]', '{"role":"judge","finished":"all"}']) expect(parseProgress(raw)).toEqual(fresh);
});

it('works without storage', () => {
  const blocked = () => { throw new DOMException('denied', 'SecurityError'); };
  expect(loadProgress(blocked)).toEqual(fresh);
  expect(() => saveProgress({ role: 'follower', finished: [] }, blocked)).not.toThrow();
});

it('reads back what it saved', () => {
  const items = new Map<string, string>();
  const storage = () => ({ getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) }) as unknown as Storage;
  saveProgress({ role: 'follower', finished: ['naturalTurn'] }, storage);
  expect(loadProgress(storage)).toEqual({ role: 'follower', finished: ['naturalTurn'] });
});
