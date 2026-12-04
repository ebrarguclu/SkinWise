const { checkEnv } = require('../src/config/checkEnv');

describe('checkEnv', () => {
  const CARD = { CARD_HASH_SECRET: 'long-random-value' };

  test('returns no problems with a URL, a secret key and a card hash secret', () => {
    expect(checkEnv({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_KEY: 'sb_secret_abc', ...CARD })).toEqual([]);
  });

  test('warns when CARD_HASH_SECRET is missing (DP-44)', () => {
    const problems = checkEnv({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_KEY: 'sb_secret_abc' });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/CARD_HASH_SECRET/);
  });

  test('warns when the key is a publishable key', () => {
    const problems = checkEnv({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_KEY: 'sb_publishable_abc', ...CARD });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/secret key/);
  });

  test('reports a missing URL and key', () => {
    expect(checkEnv(CARD)).toEqual([
      'SUPABASE_URL is missing in backend/.env',
      'SUPABASE_KEY is missing in backend/.env',
    ]);
  });
});
