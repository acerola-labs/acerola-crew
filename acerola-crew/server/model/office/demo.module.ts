// The demo of the office model: the simulator with fake agents (which exist only in the snapshot), and what the permission
// and message features need to answer for them.
import { DemoSimulator } from '../../../shared/demo/simulator/simulator.module';
import type { AgentInfo, PermissionDecision, PermissionRequestInfo } from '../../../shared/types.type';
import type { OfficeState } from './state.module';

/** Decision for a fake request of the demo. true = the request was the demo's (and it was answered). */
export function decideDemoPermission(state: OfficeState, requestId: string, decision: PermissionDecision): boolean {
  if (!state.demo) return false;
  const now = state.now();
  if (!state.demo.decidePermission(requestId, decision, now)) return false;
  state.demoSnap = state.demo.snapshot(now);
  state.markDirty();
  return true;
}

/** Fake request of the demo (it already comes complete in the snapshot). */
export function demoPermission(state: OfficeState, requestId: string): PermissionRequestInfo | undefined {
  return state.demoSnap?.agents.find((agent) => agent.permission?.id === requestId)?.permission;
}

/** Fake agent of the demo (exists only in the snapshot), for the message registry. */
export function demoAgent(state: OfficeState, id: string): AgentInfo | undefined {
  return state.demoSnap?.agents.find((agent) => agent.id === id);
}

/** Fake delivery of a message to a demo agent. false = it already left (or the demo was turned off). */
export function deliverDemoMessage(state: OfficeState, agentId: string, text: string): boolean {
  if (!state.demo) return false;
  const now = state.now();
  if (!state.demo.receiveMessage(agentId, text, now)) return false;
  state.demoSnap = state.demo.snapshot(now);
  state.markDirty();
  return true;
}

/** Turns the demo on or off. */
export function setDemo(state: OfficeState, enabled: boolean): void {
  if (enabled === (state.demo !== null)) return;
  const now = state.now();
  if (enabled) {
    state.demo = new DemoSimulator({ idPrefix: 'demo:' }, now);
    state.demoSnap = state.demo.snapshot(now);
  } else {
    state.demo = null;
    state.demoSnap = null;
  }
  state.recomputeRoomNames();
  state.markDirty();
}
