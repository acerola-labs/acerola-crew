// Protocol shared between the server (Node) and the client (browser): the single entry point that re-exports every type,
// which live by subject in the files below. Pure code: no Node or DOM APIs.
//
// Evolution rule: changes there must be ADDITIVE (new optional fields). Renaming/removing fields breaks the server, the
// world and the UI at the same time.
export * from './account.type';
export * from './agent.type';
export * from './delivery.type';
export * from './message.type';
export * from './permission.type';
export * from './room.type';
export * from './snapshot.type';
export * from './terminal.type';
