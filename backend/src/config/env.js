const DEV_SECRET = 'smartdukaan_dev_secret';
const WEAK_SECRETS = new Set([DEV_SECRET, 'change_this_to_a_strong_secret_key']);

export const isProduction = () => process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

/** Refuses to run in production on a missing or publicly known signing key. */
export function getJwtSecret() {
  const secret = process.env.JWT_SECRET || '';
  if (isProduction() && (!secret || WEAK_SECRETS.has(secret))) {
    throw new Error('JWT_SECRET is missing or still the example value. Set a strong secret.');
  }
  return secret || DEV_SECRET;
}

/** OTPs are shown in API responses only when a developer explicitly asks for it. */
export const allowDevOtp = () => process.env.ALLOW_DEV_OTP === 'true' && !isProduction();
