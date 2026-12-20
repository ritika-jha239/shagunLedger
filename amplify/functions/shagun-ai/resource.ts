import { defineFunction } from '@aws-amplify/backend';

export const shagunAi = defineFunction({
  name: 'shagun-ai',
  timeoutSeconds: 30,
  environment: {
    MODEL_ID: '<PASTE YOUR MODEL ID>',
    FALLBACK_MODEL_ID: 'us.amazon.nova-lite-v1:0',
  },
});
