import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// Runs the Listen-and-Repeat scoring from the app layer on its own.
const src = readFileSync('public/ext/app-ext.js', 'utf8').match(/repeat-score:start[^\n]*\n([\s\S]*?)\n\s*\/\* repeat-score:end/)![1];
const ctx = vm.createContext({ words: null, repeatScore: null });
vm.runInContext(`{${src}}`, ctx);
const score = (ref: string, said: string) => (ctx as any).repeatScore(ref, said) as { score: number; hit: boolean[]; extra: string[] };

describe('Listen and Repeat scoring', () => {
  it('gives 5 for numbers, times and units written as digits', () => {
    const same: [string, string][] = [
      ['Printing is free for the first one hundred pages each month.', 'printing is free for the 1st 100 pages each month'],
      ['Breakfast is served from seven until half past ten.', 'breakfast is served from 7 until 10:30'],
      ["Visitors must leave the building by eleven o'clock.", 'visitors must leave the building by 11:00'],
      ["Visitors must leave the building by eleven o'clock.", "visitors must leave the building by 11 o'clock"],
      ['The café offers a fifteen percent discount.', 'the cafe offers a 15% discount'],
      ['Checked bags must not weigh more than twenty-three kilograms.', 'checked bags must not weigh more than 23 kg'],
      ['It was built in the fifteenth century.', 'it was built in the 15th century'],
      ['Your room is on the fourth floor.', 'your room is on the 4th floor'],
    ];
    for (const [ref, said] of same) expect(score(ref, said), `${ref} <- ${said}`).toMatchObject({ score: 5, extra: [] });
  });
  it('accepts contractions either way', () => {
    expect(score("I'd say it's fine.", 'I would say it is fine').score).toBe(5);
    expect(score('There is a problem and it has been fixed.', "there's a problem and it's been fixed").score).toBe(5);
  });
  it('small words that differ cost the full score and show in the diff', () => {
    for (const [ref, said] of [
      ['Leave the key in the box.', 'leave a key in the box'], ['Leave the key in the box.', 'leave the key on the box'],
      ['These rooms are closed.', 'this rooms are closed'], ['She had finished the report.', 'she has finished the report'], ['It would help us.', 'it had help us'],
    ]) {
      const r = score(ref, said);
      expect(r.score, said).toBeLessThan(5);
      expect(r.score, said).toBeGreaterThanOrEqual(3);
      expect(r.hit.filter((x) => !x), said).toHaveLength(1);
    }
  });
  it('names extra words and does not give 5 for them', () => {
    const r = score('Please stay with the group.', 'please stay here with the group');
    expect(r.score).toBeLessThan(5);
    expect(r.extra).toEqual(['here']);
  });
  it('exact sentence is 5, silence is 0', () => {
    expect(score('Please stay with the group.', 'please stay with the group').score).toBe(5);
    expect(score('Please stay with the group.', '').score).toBe(0);
  });
  it('a lost or added "not" changes the meaning and caps the score', () => {
    expect(score('Helmets must not be worn inside the archive room.', 'helmets must be worn inside the archive room').score).toBeLessThanOrEqual(3);
    expect(score('Helmets must be worn inside the archive room.', 'helmets must not be worn inside the archive room').score).toBeLessThanOrEqual(3);
  });
});
