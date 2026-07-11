import 'dotenv/config';
import { runAuthFlow } from './auth.js';

runAuthFlow().catch((err) => {
  console.error('Authorization failed:', err.message);
  process.exit(1);
});
