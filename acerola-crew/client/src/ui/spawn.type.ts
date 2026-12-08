// Types of the "New agent" panel.

/** State of a start request as the server reports it. */
export interface SpawnInfo {
  id: string;
  status: 'queued' | 'sent' | 'opened' | 'failed';
  error?: string;
  how?: 'cli' | 'app';
  note?: string;
}

/** A project folder offered in the list. */
export interface FolderOption {
  path: string;
  name: string;
  lastAt: number;
  sessions?: number;
}

/** An attachment waiting to be sent, with its row and optional preview URL. */
export interface PendingFile {
  file: File;
  url?: string;
  el: HTMLElement;
}
