// Message router — forwards raw WebSocket frames from phone to PC only, never stores content

'use strict';

const { WebSocket } = require('ws');
const { logger } = require('./logger');

/**
 * Routes a raw message from a phone client to the PC client in the same session.
 * If the PC client is absent or disconnected, the message is silently dropped.
 * Message content is never parsed, inspected, or stored.
 *
 * @param {object} session - The session object from session.js (must have .clients Map)
 * @param {string|Buffer} rawMessage - The raw WebSocket message frame received from the phone
 * @returns {void}
 */
function relayMessage(session, rawMessage) {
  if (!session) {
    return;
  }

  const pcClient = session.clients.get('pc');

  // Drop silently if PC is not connected or its socket is not open
  if (!pcClient || pcClient.readyState !== WebSocket.OPEN) {
    return;
  }

  try {
    pcClient.send(rawMessage);
  } catch (err) {
    logger.error({
      ts: new Date().toISOString(),
      event: 'internal_error',
      sessionId: session.sessionId,
      clientType: 'pc',
      ip: null,
      detail: 'relay send failed'
    });
  }
}

module.exports = { relayMessage };
