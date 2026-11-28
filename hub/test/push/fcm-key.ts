// A throwaway service-account key for the push tests, in `FCM_SERVICE_ACCOUNT`'s form (its JSON, base64), with its
// public half to check a JWT's signature.

import { generateKeyPairSync } from 'node:crypto';

export function testAccount() {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const json = { client_email: 'hub@orrery-test.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };
  return { base64: Buffer.from(JSON.stringify(json)).toString('base64'), publicKey, email: json.client_email };
}
