import { describe, expect, it } from 'vitest';
import { App } from '../src/App';

describe('C01 bootstrap smoke suite', () => {
  it('exports the root App component cleanly', () => {
    expect(typeof App).toBe('function');
  });

  it('runs deterministic arithmetic assertions in Node environment', () => {
    expect(1 + 1).toBe(2);
  });
});
