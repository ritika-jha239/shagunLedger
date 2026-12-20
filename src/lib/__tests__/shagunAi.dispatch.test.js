/* global afterEach, expect, it, vi */
import { BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime';
import { handler } from '../../../amplify/functions/shagun-ai/handler';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it.each([
  ['extractName', { imageBase64: '/9j/' }, { name: 'R.K. Gupta', confidence: 'high' }],
  ['matchHousehold', {
    rawName: 'R.K. Gupta',
    householdsJson: JSON.stringify([{ id: 'gupta', displayName: 'Gupta family' }]),
  }, { householdId: 'gupta', confidence: 'high', reason: 'Matching initials and surname.' }],
])('dispatches synthesized %s events', async (fieldName, args, expected) => {
  vi.stubEnv('MODEL_ID', 'dispatch-test');
  const send = vi.spyOn(BedrockRuntimeClient.prototype, 'send').mockResolvedValue({
    output: { message: { content: [{ text: JSON.stringify(expected) }] } },
  });
  await expect(handler({ typeName: 'Query', fieldName, arguments: args })).resolves.toEqual(expected);
  expect(send).toHaveBeenCalledOnce();
});

it('also accepts nested fieldName and args', async () => {
  await expect(handler({ info: { fieldName: 'matchHousehold' }, args: {
    rawName: 'R.K. Gupta', householdsJson: '[]',
  } })).resolves.toMatchObject({ householdId: null });
});

it('reports an unknown field clearly', async () => {
  await expect(handler({ fieldName: 'unknown' })).rejects.toThrow('Unknown field: unknown');
});

it.each(['{}', '{"name":"Best wishes","confidence":"high"}'])('returns low confidence for %s', async (text) => {
  vi.stubEnv('MODEL_ID', 'primary-test');
  vi.spyOn(BedrockRuntimeClient.prototype, 'send').mockResolvedValue({ output: { message: { content: [{ text }] } } });
  await expect(handler({ fieldName: 'extractName', arguments: { imageBase64: '/9j/' } }))
    .resolves.toEqual({ name: null, confidence: 'low' });
});

it('retries an eligible model failure once with the same Converse body', async () => {
  vi.stubEnv('MODEL_ID', 'primary-test');
  vi.stubEnv('FALLBACK_MODEL_ID', 'fallback-test');
  const denied = Object.assign(new Error('Access to the model was denied'), { name: 'AccessDeniedException' });
  const send = vi.spyOn(BedrockRuntimeClient.prototype, 'send').mockRejectedValueOnce(denied).mockResolvedValueOnce({
    output: { message: { content: [{ text: 'Result: {"name":"R.K. Gupta","confidence":"high"}' }] } },
  });
  await expect(handler({ fieldName: 'extractName', arguments: { imageBase64: '/9j/' } }))
    .resolves.toEqual({ name: 'R.K. Gupta', confidence: 'high' });
  expect(send).toHaveBeenCalledTimes(2);
  const [{ input: primary }, { input: fallback }] = send.mock.calls.map(([command]) => command);
  expect(primary.modelId).toBe('primary-test');
  expect(fallback).toEqual({ ...primary, modelId: 'fallback-test' });
});

it('surfaces unrelated validation errors without trying the fallback', async () => {
  vi.stubEnv('MODEL_ID', 'primary-test');
  vi.stubEnv('FALLBACK_MODEL_ID', 'fallback-test');
  const invalid = Object.assign(new Error('The input image is too large'), { name: 'ValidationException' });
  const send = vi.spyOn(BedrockRuntimeClient.prototype, 'send').mockRejectedValue(invalid);
  await expect(handler({ fieldName: 'extractName', arguments: { imageBase64: '/9j/' } }))
    .rejects.toThrow('The input image is too large');
  expect(send).toHaveBeenCalledOnce();
});
