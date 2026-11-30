// Writes the files of an export to disk, for the tools of the server that export (`export_stl`,
// `export`). The engine may run in the app, so the files arrive as base64 and are written here.
//
// One file (`layout: 'file'`) is written to the caller's path and replaces what is there, whole or
// not at all (`writeWhole`). A set
// (`layout: 'directory'`) goes into the folder the caller named, and its file names were not chosen
// by the caller one by one, so:
// - nothing is written unless every file can be: a name longer than the file system allows, two
//   names that differ only in the case of letters, a name taken by something that is not a file,
//   and a file that already exists without `overwrite` are found first;
// - the files are first written into a folder of this call inside the target and moved once all of
//   them are on disk, so a failure while writing leaves the target as it was instead of a part of
//   the set;
// - a folder this call had to create is taken away again when the export fails.
// A set knows only files directly in the target folder: a path with a folder is refused before
// this is called.
import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { access, chmod, lstat, mkdir, mkdtemp, readlink, realpath, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

// A failure the caller of a tool can do something about; its message is the answer of the tool.
export class Failure extends Error {}

// Where a path leads through links, also when the file at the end is not there yet (a link to a
// file to be made): the path a write in place would write to.
async function throughLinks(target: string, depth = 0): Promise<string> {
  try {
    return await realpath(target);
  } catch (error) {
    // links in a ring lead to no file: said, where the first link would become a file
    if ((error as NodeJS.ErrnoException).code === 'ELOOP') throw new Failure(`${target} is a link that leads back to itself`);
  }
  const link = await readlink(target).catch(() => undefined);
  if (link === undefined) return target;
  if (depth >= 8) throw new Failure(`${target} is a link behind more than 8 links to a file that is not there`);
  return throughLinks(resolve(dirname(target), link), depth + 1);
}

// Writes a whole file so that a failure on the way leaves what was there: into a file of this call
// beside the target (`.trymesh-<random>.tmp`), moved over the target once all of it is on disk.
// Written in place, a save that ran out of space after 12 bytes left 12 bytes of the project (the
// reviews of 2026-11-30).
// - A target that is a link is written through, as a write in place would: the file it leads to
//   is the one replaced, or made.
// - The file is a new one under the old name. It is given the permission bits of the one it
//   replaces; the owner, hard links to the old file and its extended attributes are not kept.
// - Where no file can be made beside the target (a folder that takes no new files), the target is
//   written in place, as a file that is there can be.
// - A crash between the write and the move leaves the file of the call behind; nothing waits for
//   the disk to have the bytes (no fsync), so this guards against a write that fails, not against
//   a power cut.
export async function writeWhole(target: string, data: string | Uint8Array): Promise<void> {
  const real = await throughLinks(target);
  const found = await stat(real).catch(() => undefined);
  if (found?.isDirectory()) throw new Failure(`${target} is a directory, not a file`);
  // In place, as before: what is no regular file (a device, a pipe) stays what it is, and a file
  // made read-only is refused. A move over either needs only a folder that takes new files.
  const writable = (): Promise<boolean> => access(real, constants.W_OK).then(
    () => true,
    () => false,
  );
  if (found && (!found.isFile() || !(await writable()))) return writeFile(real, data);
  const beside = join(dirname(real), `.trymesh-${randomBytes(6).toString('hex')}.tmp`);
  try {
    await writeFile(beside, data, { flag: 'wx' });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code ?? '';
    // a file of that name that was there already is somebody else's
    if (code !== 'EEXIST') await rm(beside, { force: true }).catch(() => undefined);
    // no file can be made beside the target (a folder that takes none, or no folder at all): the
    // write in place does what can be done, and its error names the target
    if (['EACCES', 'EPERM', 'EROFS', 'ENOENT', 'ENOTDIR'].includes(code)) return writeFile(real, data);
    throw error;
  }
  try {
    if (found) await chmod(beside, found.mode & 0o7777);
    await rename(beside, real);
  } catch (error) {
    await rm(beside, { force: true }).catch(() => undefined);
    throw error;
  }
}

export interface OutFile {
  name: string; // the name of the file in the target folder; not used for one file
  subject: string; // what a message calls the file: the body it holds, or its name
  base64: string;
  about: Record<string, unknown>; // what the answer says about the file next to its path and its size
}
// The two messages that speak of what the files hold.
export interface Wording {
  tooLong(subjects: string[], limit: number): string;
  sameName(first: string, second: string): string;
}
export type Written = { path: string; bytes: number } & Record<string, unknown>;

const MAX_FILE_NAME = 255; // bytes: the limit of a file name on the common file systems
const reason = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export async function writeExport(target: string, layout: 'file' | 'directory', given: OutFile[], overwrite: boolean, wording: Wording): Promise<{ files: Written[]; note?: string }> {
  const perFile = layout === 'directory';
  const files = given.map((file) => ({ ...file, path: perFile ? join(target, file.name) : target }));
  const existing: string[] = []; // files of the set that are on disk already
  if (perFile) {
    // a file name is limited to 255 bytes on the common file systems; found before anything is written
    const long = files.filter((file) => Buffer.byteLength(file.name) > MAX_FILE_NAME);
    if (long.length) throw new Failure(wording.tooLong(long.map((file) => file.subject), MAX_FILE_NAME));
    // File names were not named by the caller one by one: nothing is written unless every file
    // can be written without replacing or shadowing another.
    const seen = new Map<string, string>();
    for (const file of files) {
      const folded = file.path.toLowerCase();
      const other = seen.get(folded);
      if (other !== undefined) throw new Failure(wording.sameName(other, file.subject));
      seen.set(folded, file.subject);
    }
    for (const file of files) {
      const found = await lstat(file.path).catch(() => undefined);
      // something that is not a file (a directory of that name) cannot be replaced by one
      if (found && !found.isFile()) throw new Failure(`nothing was written, ${file.path} exists and is not a file`);
      if (found) existing.push(file.path);
    }
    if (existing.length && !overwrite) throw new Failure(`nothing was written, these files already exist: ${existing.join(', ')} (choose another directory or pass overwrite: true)`);
  }
  const directory = perFile ? target : dirname(target);
  // the first directory this call had to create, if any: taken away again when the export fails
  const created = await mkdir(directory, { recursive: true }).catch((error) => {
    throw new Failure(`nothing was written, the directory ${directory} cannot be created: ${reason(error)}`);
  });
  const tidy = async (): Promise<void> => {
    if (created === undefined) return;
    // only directories that are still empty, from the target up to the first one created
    for (let at = directory; at.length >= created.length; at = dirname(at)) {
      if (!(await rmdir(at).then(() => true, () => false)) || at === created) break;
    }
  };
  const written: Written[] = [];
  if (!perFile) {
    try {
      for (const file of files) {
        const bytes = Buffer.from(file.base64, 'base64');
        await writeWhole(file.path, bytes);
        written.push({ path: file.path, ...file.about, bytes: bytes.length });
      }
    } catch (error) {
      await tidy();
      throw new Failure(`the export failed: ${reason(error)}`);
    }
    return { files: written };
  }
  // The files are first written into a directory of this call inside the target, under their
  // final names, and moved once all of them are on disk. A failure while writing (a full disk,
  // a name or a path the file system refuses) leaves the target as it was instead of a part of the
  // set. The directory is new for every call (mkdtemp), so two exports, or a file of the user,
  // cannot get in each other's way.
  let staging: string | undefined;
  const moved: string[] = [];
  let failure: string | undefined;
  let nothingLeft = false;
  try {
    staging = await mkdtemp(join(target, '.trymesh-export-'));
    for (const file of files) {
      const bytes = Buffer.from(file.base64, 'base64');
      await writeFile(join(staging, file.name), bytes);
      written.push({ path: file.path, ...file.about, bytes: bytes.length });
    }
    for (const file of files) {
      await rename(join(staging, file.name), file.path);
      moved.push(file.path);
    }
  } catch (error) {
    // A move that fails after others succeeded: the new files that replaced nothing are removed
    // again; a file that replaced an old one cannot be brought back and is named.
    const added = moved.filter((file) => !existing.includes(file));
    const replaced = moved.filter((file) => existing.includes(file));
    const kept = (await Promise.all(added.map((file) => rm(file, { force: true }).then(() => undefined, () => file)))).filter((file) => file !== undefined);
    const left = [
      replaced.length ? `these files had already been replaced by new ones: ${replaced.join(', ')}` : '',
      kept.length ? `these new files could not be removed again: ${kept.join(', ')}` : '',
    ].filter((text) => text !== '');
    nothingLeft = left.length === 0;
    failure = `the export failed: ${reason(error)}. ${nothingLeft ? 'Nothing of it was left in the directory' : `The set is not complete; ${left.join('; ')}`}`;
  }
  // the directory of the call goes in every case; one that cannot be removed is said, not hidden
  const stale = staging === undefined ? undefined : await rm(staging, { recursive: true, force: true }).then(() => undefined, () => staging);
  const leftover = stale === undefined ? '' : `the temporary directory ${stale} could not be removed`;
  if (failure !== undefined) {
    if (nothingLeft && stale === undefined) await tidy();
    throw new Failure(leftover ? `${failure}; ${leftover}` : failure);
  }
  return { files: written, ...(leftover ? { note: leftover } : {}) };
}
