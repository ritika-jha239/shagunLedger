/* global expect, it */
import { isConditionalFailure } from '../errors';

it.each([
  ['top-level errorType', { errorType: 'DynamoDB:ConditionalCheckFailedException' }, true],
  ['nested error', { errors: [{ extensions: { errorType: 'conditionalcheckfailedexception' } }] }, true],
  ['thrown Error', new Error('ConditionalCheckFailed while saving'), true],
  ['mixed errors', { errors: [{ message: 'Unrelated' }, { message: 'ConditionalCheckFailed' }] }, true],
  ['unrelated error', { errors: [{ errorType: 'Unauthorized', message: 'Could not save' }] }, false],
])('detects conditional failures in %s', (_label, input, expected) => {
  expect(isConditionalFailure(input)).toBe(expected);
});
