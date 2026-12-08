// Where a creative's saved copy lives, and how a new one replaces it.
//
//   captures/<id>/session.har, record/, replay/   the current copy, which the app plays
//   captures/<id>/next/                             a new recording, until its offline check is done
//   captures/<id>/history/<time>/                   earlier copies, kept when a new one replaces them
//   captures/<id>/failed/                           the last new recording that failed its check
//
// A new recording only replaces the current copy once it passes the offline
// check, so a failed re-record never loses a working copy. Nothing is deleted:
// the copy it replaces moves to history/.
import { existsSync } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';

export const CAPTURES = new URL('./captures/', import.meta.url).pathname;
export const captureDir = (id) => `${CAPTURES}${id}`;
export const stagingDir = (id) => `${captureDir(id)}/next`;
export const hasCurrent = (id) => existsSync(`${captureDir(id)}/session.har`);
export const hasStaged = (id) => existsSync(`${stagingDir(id)}/session.har`);

const PARTS = ['session.har', 'record', 'replay'];
const stamp = (d) => d.toISOString().replace(/[:.]/g, '-');

// Make the staged recording the current copy. The current copy, if any, moves to history/.
export async function promote(id) {
  const dir = captureDir(id), next = stagingDir(id);
  if (hasCurrent(id)) {
    const keep = `${dir}/history/${stamp((await stat(`${dir}/session.har`)).mtime)}`;
    await mkdir(keep, { recursive: true });
    for (const p of PARTS) if (existsSync(`${dir}/${p}`)) await rename(`${dir}/${p}`, `${keep}/${p}`);
  }
  for (const p of PARTS) if (existsSync(`${next}/${p}`)) await rename(`${next}/${p}`, `${dir}/${p}`);
  await rm(next, { recursive: true, force: true });
}

// Set a staged recording that failed its check aside in failed/, replacing the previous failure.
export async function setAside(id) {
  const failed = `${captureDir(id)}/failed`;
  await rm(failed, { recursive: true, force: true });
  await rename(stagingDir(id), failed);
}
