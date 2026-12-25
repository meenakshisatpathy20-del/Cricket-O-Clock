import { expect, it } from 'vitest';
import { hideSecrets } from '../../src/server/redact.ts';

it('hides anything private in a crash message, and leaves a normal one alone', () => {
  const key = `gsk_${'aB3'.repeat(14)}`, jwt = `eyJhbGciOiJIUzI1NiJ9.${'eyJzdWIi'.repeat(4)}.${'Zx81'.repeat(9)}`;
  const text = hideSecrets(`fan@example.com saw postgres://cricket:hunter22@db:5432/x and ${key} and ${jwt} and /a?key=abc123 and password: letmein99`);
  for (const secret of ['fan@example.com', 'hunter22', key, jwt, 'abc123', 'letmein99']) expect(text).not.toContain(secret);
  for (const plain of ["Cannot read properties of undefined (reading 'legal')", 'Minified React error #418', 'Failed to fetch at /match/demo', 'Loading chunk 4821 failed']) expect(hideSecrets(plain)).toBe(plain);
});
