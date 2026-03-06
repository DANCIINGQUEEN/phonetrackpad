// WebSocket message schema whitelist validator — throws on any violation

'use strict';

const ALLOWED_TYPES = new Set([
  'move',
  'click',
  'dblclick',
  'scroll',
  'dragstart',
  'dragend',
  'ping',
  'pong'
]);

/**
 * Asserts that a value is a finite number within [min, max].
 * @param {string} fieldName
 * @param {*} value
 * @param {number} min
 * @param {number} max
 */
function assertNumber(fieldName, value, min, max) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Field "${fieldName}" must be a finite number`);
  }
  if (value < min || value > max) {
    throw new Error(`Field "${fieldName}" must be between ${min} and ${max}, got ${value}`);
  }
}

/**
 * Validates an incoming WebSocket message object against the allowed schema.
 * Throws an Error describing the violation on any schema breach.
 * Never silently passes an invalid message.
 *
 * @param {*} message - Parsed message object (must already be parsed from JSON)
 * @throws {Error} on any schema violation
 */
function validateMessage(message) {
  if (message === null || typeof message !== 'object' || Array.isArray(message)) {
    throw new Error('Message must be a non-null, non-array object');
  }

  const { type } = message;

  if (typeof type !== 'string') {
    throw new Error('Message "type" field must be a string');
  }

  if (!ALLOWED_TYPES.has(type)) {
    throw new Error(`Unknown message type: "${type}"`);
  }

  switch (type) {
    case 'move':
      assertNumber('dx', message.dx, -500, 500);
      assertNumber('dy', message.dy, -500, 500);
      break;

    case 'click':
      if (message.button !== 'left' && message.button !== 'right') {
        throw new Error(`Field "button" must be "left" or "right", got "${message.button}"`);
      }
      break;

    case 'scroll':
      if (typeof message.dx !== 'number' || !Number.isFinite(message.dx)) {
        throw new Error('Field "dx" must be a finite number');
      }
      if (typeof message.dy !== 'number' || !Number.isFinite(message.dy)) {
        throw new Error('Field "dy" must be a finite number');
      }
      break;

    case 'dblclick':
    case 'dragstart':
    case 'dragend':
    case 'ping':
    case 'pong':
      // Only type field required — no additional fields to validate
      break;

    default:
      // Should never reach here due to ALLOWED_TYPES check above
      throw new Error(`Unhandled message type: "${type}"`);
  }
}

module.exports = { validateMessage, ALLOWED_TYPES };
