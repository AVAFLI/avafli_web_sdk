import { vi } from 'vitest';

// The browser perimeter (src/perimeter.ts) injects Google's reCAPTCHA script
// into <head>; under happy-dom that script never loads or errors, so every
// registration would wait the loader's full timeout. Stub it for the whole
// suite: no token by default. A test that wants a token sets
//   vi.mocked(getPerimeterToken).mockResolvedValue('…')
vi.mock('../src/perimeter', () => ({
  getPerimeterToken: vi.fn(async () => undefined),
}));
