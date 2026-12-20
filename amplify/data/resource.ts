import { a, defineData, type ClientSchema } from '@aws-amplify/backend';
import { shagunAi } from '../functions/shagun-ai/resource';

const schema = a.schema({
  Event: a.model({
    name: a.string().required(),
    date: a.string(),
  }).authorization((allow) => [allow.authenticated()]),

  Household: a.model({
    displayName: a.string().required(),
    city: a.string(),
    aliases: a.string().array(),
  }).authorization((allow) => [allow.authenticated()]),

  Entry: a.model({
    fingerprint: a.string().required(),
    eventId: a.string().required(),
    householdId: a.string().required(),
    rawName: a.string().required(),
    amount: a.integer().required(),
    countedBy: a.string().required(),
    countedAt: a.datetime().required(),
  }).identifier(['fingerprint']).authorization((allow) => [allow.authenticated()]),

  extractName: a.query()
    .arguments({ imageBase64: a.string().required() })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(shagunAi)),

  matchHousehold: a.query()
    .arguments({ rawName: a.string().required(), householdsJson: a.string().required() })
    .returns(a.json())
    .authorization((allow) => [allow.authenticated()])
    .handler(a.handler.function(shagunAi)),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'userPool',
  },
});
