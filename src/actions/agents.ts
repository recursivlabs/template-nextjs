'use server';

import type { Agent } from '@recursiv/sdk';
import { getAuthedSdk } from '@/lib/recursiv';

/**
 * The agents this user can chat with: the app's assistant (RECURSIV_AGENT_ID, set by provision_app, open to every
 * signed-in user of the app) first, then any agents the user owns.
 */
export async function listAgents(): Promise<Agent[]> {
  const sdk = await getAuthedSdk();
  const { data: own } = await sdk.agents.list({ limit: 20 });
  const appAgentId = process.env.RECURSIV_AGENT_ID;
  if (!appAgentId || own.some((a) => a.id === appAgentId)) return own;
  const assistant = { id: appAgentId, name: 'Assistant', username: 'assistant' } as Agent;
  return [assistant, ...own];
}

export async function chatWithAgent(agentId: string, message: string, conversationId?: string) {
  const sdk = await getAuthedSdk();
  return sdk.agents.chat(agentId, { message, conversation_id: conversationId });
}
