// Provider boundary. A real adapter must implement this contract after vendor,
// phone number, webhook signature, and pricing have been verified.
export class CrmChannelDisconnectedError extends Error {
  constructor() { super('Channel WhatsApp belum terhubung'); this.code = 'CRM_CHANNEL_DISCONNECTED'; }
}

export const disconnectedCrmProvider = Object.freeze({
  name: null,
  health: async () => ({ channel:'disconnected',provider:null,can_send:false,estimated_cost_available:false }),
  sendMessage: async () => { throw new CrmChannelDisconnectedError(); },
  sendMedia: async () => { throw new CrmChannelDisconnectedError(); },
  sendTemplate: async () => { throw new CrmChannelDisconnectedError(); },
  verifyWebhook: async () => false,
  parseWebhook: async () => { throw new CrmChannelDisconnectedError(); },
});
