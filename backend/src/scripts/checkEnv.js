/** Runs while Vercel installs a production build. Failing here keeps the version that is live now. */
import { getJwtSecret } from '../config/env.js';

if (process.env.VERCEL_ENV === 'production') {
  getJwtSecret();
  for (const name of ['MONGO_URI', 'CORS_ORIGIN']) {
    if (!process.env[name]) throw new Error(`${name} is missing. Add it in the Vercel project settings.`);
  }
}
