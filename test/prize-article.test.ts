import { describe, it, expect } from 'vitest';
import { winPrizeText, stripHeadline } from '../src/ui/v2/v2-theme';

describe('prize headline article', () => {
  it('a / an for a single item', () => {
    expect(winPrizeText('PlayStation 5')).toBe('Win a PlayStation 5');
    expect(winPrizeText('Apple Watch Ultra 3')).toBe('Win an Apple Watch Ultra 3');
    expect(winPrizeText('$500 Amazon Gift Card')).toBe('Win a $500 Amazon Gift Card');
    expect(winPrizeText('4K TV')).toBe('Win a 4K TV');
    expect(winPrizeText('2-Night Stay in Tokyo')).toBe('Win a 2-Night Stay in Tokyo');
  });
  it('no article for a count or an existing article', () => {
    expect(winPrizeText('5,000 GEMS')).toBe('Win 5,000 GEMS');
    expect(winPrizeText('5000 Gems')).toBe('Win 5000 Gems');
    expect(winPrizeText('100+ Spins')).toBe('Win 100+ Spins');
    expect(winPrizeText('A Trip to Italy')).toBe('Win A Trip to Italy');
    expect(winPrizeText('an iPad')).toBe('Win an iPad');
    expect(stripHeadline('5,000 GEMS', 5000)).toBe('Win 5,000 GEMS');
  });
});
