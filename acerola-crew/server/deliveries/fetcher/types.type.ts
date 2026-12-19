// Types of the file fetcher: the results it hands back and the requests it parks until the host helper answers.
import type { ProjectFiles } from '../project-files.module';
import type { Attachment } from '../../spawn/attachments.module';

/** Result of fetching one file: its bytes, or an error with the HTTP status. */
export type FetchResult = { data: Buffer } | { error: string; status: number };
/** Result of listing a project: its files, or an error with the HTTP status. */
export type ListResult = ProjectFiles | { error: string; status: number };
/** Result of writing attachments: the saved paths in order, or an error message. */
export type WriteResult = string[] | { error: string };

/**
 * One request of the helper's round: a file to read; with `list`, a project folder to list; with `write`, the
 * attachments of a message to write (`files`, in base64; `path` is left empty).
 */
export interface HostFileRequest {
  id: string;
  path: string;
  list?: true;
  write?: true;
  files?: Array<{ name: string; type: string; data: string }>;
}

/** A request to write attachments, waiting for the helper. */
export interface PendingWrite {
  id: string;
  files: readonly Attachment[];
  sent: boolean;
  done: (r: WriteResult) => void;
}

/** A request to list a project folder, waiting for the helper. */
export interface PendingList {
  id: string;
  root: string;
  sent: boolean;
  done: (r: ListResult) => void;
}

/** A request to read a file, waiting for the helper. */
export interface Pending {
  id: string;
  path: string;
  sent: boolean;
  at: number;
  done: (r: FetchResult) => void;
}
