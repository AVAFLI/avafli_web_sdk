import { describe, it, expect } from 'vitest';
import { prizeName, winPrizeText, wonHeadline, wonShareText } from '../src/ui/v2/v2-theme';

describe('winner splash prize line ("You’ve won:")', () => {
  it('names the prize as a thing, with a capitalised article', () => {
    expect(wonHeadline('15,000 GEMS', 100)).toBe('15,000 GEMS');
    expect(wonHeadline('Trip to Italy', 5000)).toBe('A Trip to Italy');
    expect(wonHeadline('iPhone 16', 999)).toBe('An iPhone 16');
    expect(wonHeadline('$500 Amazon Gift Card', 500)).toBe('A $500 Amazon Gift Card');
  });
  it('keeps a name that already carries its article', () => {
    expect(wonHeadline('A Trip to Italy', 5000)).toBe('A Trip to Italy');
    expect(wonHeadline('an iPad', 500)).toBe('an iPad');
  });
  it('drops a leading "Win" a publisher typed into the description', () => {
    expect(prizeName('Win a Trip to Italy')).toBe('a Trip to Italy');
    expect(wonHeadline('Win a Trip to Italy', 5000)).toBe('a Trip to Italy');
    expect(wonHeadline('WIN 15,000 GEMS', 100)).toBe('15,000 GEMS');
    expect(winPrizeText('Win a Trip')).toBe('Win a Trip');
    expect(winPrizeText('Win Trip')).toBe('Win a Trip');
  });
  it('cash keeps the lockup', () => {
    expect(wonHeadline('', 1000)).toBe('$1,000.00 CASH PRIZE');
    expect(wonHeadline('Cash', 250)).toBe('$250.00 CASH PRIZE');
  });
});

describe('share line object ("I just won …")', () => {
  it('lowercase article, counts bare, cash in words', () => {
    expect(wonShareText('$500 Amazon Gift Card', 500)).toBe('a $500 Amazon Gift Card');
    expect(wonShareText('iPhone 16', 999)).toBe('an iPhone 16');
    expect(wonShareText('15,000 GEMS', 100)).toBe('15,000 GEMS');
    expect(wonShareText('A Trip to Italy', 5000)).toBe('a Trip to Italy');
    expect(wonShareText('', 1000)).toBe('$1,000.00 in cash');
  });
});
