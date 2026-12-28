// `ayr staging password|setup|deploy`, on the owner's devbox, from a checkout of the client repo, under
// `secrets run` with the client's own Cloudflare token.

import { randomInt } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createGit, repoOfRemote } from '../src/adapters/git.ts';
import { createPages } from '../src/adapters/pages.ts';
import { exec as realExec, type Exec } from '../src/adapters/process.ts';
import { parseConfig } from '../src/config.ts';
import {
  LOCK, lockProbes, lockVerdict, PASSWORD, ROUTES, SHORTEST_PASSWORD, stagingBranch, stagingSettings, stagingTarget, unlocked, type Project,
} from '../src/staging.ts';
import type { Sha } from '../src/types.ts';

const KIT = resolve(import.meta.dirname, '..');
const USAGE = [
  'Usage: ayr staging password | secrets put <client>/staging    make the test site\'s password',
  '       ayr staging setup                                      create the locked project in the client\'s account',
  '       ayr staging deploy                                     put this commit on it, and check the lock',
].join('\n');

type Env = Record<string, string | undefined>;

export interface StagingOptions {
  config?: string; // default <kit>/client.json
  cwd?: string;
  fetch?: typeof fetch;
  exec?: Exec;
  wrangler?: string;
  tty?: boolean;
  sleep?: (ms: number) => Promise<void>;
  say?: (line: string) => void;
}

/** Five groups of four, without the characters people mix up, since it gets typed on a phone. */
export function newPassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 5 }, () => Array.from({ length: 4 }, () => letters[randomInt(letters.length)]).join('')).join('-');
}

/** One Pages project by name: null when the account has none. */
function cloudflare(env: Env, fetcher: typeof fetch) {
  const missing = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'].filter(name => !env[name]);
  if (missing.length > 0) throw new Error(`Missing ${missing.join(', ')}. Run this under \`secrets run <client file> --\`, with the token for the client's own account.`);
  return async (method: 'GET' | 'POST' | 'PATCH', name: string, body?: object): Promise<Project | null> => {
    const answer = await fetcher(`https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/pages/projects${name ? `/${name}` : ''}`, {
      method,
      headers: { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (method === 'GET' && answer.status === 404) return null;
    const read = (await answer.json().catch(() => ({}))) as { success?: boolean; result?: Project; errors?: { message?: string }[] };
    // Never the request, which holds the password.
    if (!answer.ok || !read.success || !read.result) throw new Error(`Cloudflare ${method} ${name || 'pages/projects'} answered ${answer.status}: ${read.errors?.map(error => error.message).filter(Boolean).join('; ') || 'no reason given'}`);
    return read.result;
  };
}

function loadConfig(options: StagingOptions) {
  const path = options.config ?? join(KIT, 'client.json');
  const config = parseConfig(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''), path);
  if (!config.release) throw new Error(`${path} has no release block, so this repo has no \`ayr staging\`.`);
  return { ...config, release: config.release };
}

export async function setup(env: Env, options: StagingOptions = {}): Promise<string> {
  const { release } = loadConfig(options);
  const { project, site } = stagingTarget(release);
  const password = env[PASSWORD] ?? '';
  if (password.length < SHORTEST_PASSWORD) {
    throw new Error(`${PASSWORD} is ${password ? 'too short' : 'not set'}. Make one with \`ayr staging password | secrets put <client>/staging\`, then run this under \`secrets run <client file>,<client>/staging --\`.`);
  }
  const api = cloudflare(env, options.fetch ?? fetch);
  const found = await api('GET', project);
  if (found?.source) throw new Error(`The Pages project ${project} builds from git, so it can't be locked. Name a new project in release.stagingProject.`);
  if (found) await api('PATCH', project, stagingSettings(password, null));
  else await api('POST', '', { name: project, production_branch: 'main', ...stagingSettings(password, await api('GET', release.deploy.project)) });
  const now = await api('GET', project);
  const wrong = now ? unlocked(now, project, site) : `Cloudflare has no Pages project ${project} after making it.`;
  if (wrong) throw new Error(wrong);
  if (!found) return `Created ${project}, closed to everyone until the first \`ayr staging deploy\`. If the site keeps data, give this project a database or storage of its own first, never the live one's.`;
  // Cloudflare fixes a deployment's secrets when it is made, so what is already up keeps what it had.
  return `Saved the password for ${project}. It takes effect at the next \`ayr staging deploy\`. Until then the test site is as it was, and older deployments and branch previews stay that way until they are deleted in Cloudflare.`;
}

export async function deploy(env: Env, options: StagingOptions = {}): Promise<string> {
  const exec = options.exec ?? realExec;
  const fetcher = options.fetch ?? fetch;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>(done => setTimeout(done, ms)));
  const say = options.say ?? ((line: string) => console.error(line));
  const config = loadConfig(options);
  const { project, site } = stagingTarget(config.release);
  const api = cloudflare(env, fetcher);
  const wrangler = options.wrangler ?? join(KIT, 'node_modules', '.bin', 'wrangler');
  if (!existsSync(wrangler)) throw new Error(`No wrangler at ${wrangler}. Install it with:\n  npm install --prefix ${KIT} --no-save wrangler@4`);

  const here = options.cwd ?? process.cwd();
  const ask = async (cwd: string, ...args: string[]): Promise<string> => {
    const ran = await exec('git', args, { cwd });
    if (ran.code !== 0) throw new Error(`git ${args.join(' ')} exited ${ran.code}: ${ran.stderr.trim()}`);
    return ran.stdout.toString('utf8').trim();
  };
  const cwd = await ask(here, 'rev-parse', '--show-toplevel');
  const origin = repoOfRemote(await ask(cwd, 'remote', 'get-url', 'origin'));
  if (origin?.toLowerCase() !== config.repo?.toLowerCase()) throw new Error(`This checkout's origin is ${origin ?? 'not set'}, but the client config is for ${config.repo}.`);

  const scratch = mkdtempSync(join(tmpdir(), 'ayr-staging-'));
  const git = createGit({ cwd, scratch });
  let root: string | null = null;
  try {
    const dirty = await git.dirty();
    if (dirty.length > 0) throw new Error(`Commit first, so the test site matches a commit. Not committed: ${dirty.slice(0, 5).join(', ')}`);
    const commit = (await ask(cwd, 'rev-parse', 'HEAD')) as Sha;
    const branch = stagingBranch(commit, await git.main(), await ask(cwd, 'branch', '--show-current'));
    const now = await api('GET', project);
    const wrong = now ? unlocked(now, project, site) : `There is no Pages project ${project}. Run \`ayr staging setup\`.`;
    if (wrong) throw new Error(wrong);

    root = await git.checkout(commit);
    for (const command of config.release.deploy.build) await git.runIn(root, command);
    const files = lock(root, config.release.deploy.dir);
    const pages = createPages({ accountId: env.CLOUDFLARE_ACCOUNT_ID ?? '', token: env.CLOUDFLARE_API_TOKEN ?? '', fetch: fetcher, exec, wrangler, scratch });
    const made = await pages.deploy({ project, root, dir: config.release.deploy.dir, branch, commit });
    const address = branch === 'main' ? site : made.alias ?? made.url;
    say(`Deployed ${commit.slice(0, 7)} to ${address}. Checking the lock.`);
    for (const base of new Set([made.url, address])) await checkLock(base, lockProbes(files), fetcher, sleep);
    return `${address} has ${commit.slice(0, 7)} and is locked.`;
  } finally {
    if (root) await git.drop(root).catch(() => {});
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** Puts the lock in the copy about to deploy, and returns the files of its site folder. */
export function lock(root: string, dir: string): string[] {
  const site = join(root, dir);
  if (!existsSync(site)) throw new Error(`The build made no ${dir} folder.`);
  // With a _worker.js, Pages ignores the functions folder, and the lock with it.
  if (existsSync(join(site, '_worker.js'))) throw new Error(`${dir}/_worker.js replaces the functions folder, so the lock would never run. The kit can't lock this site.`);
  const functions = join(root, 'functions');
  const own = existsSync(functions) ? readdirSync(functions).find(file => /^_middleware\.[a-z]+$/.test(file)) : undefined;
  if (own) throw new Error(`The site has its own functions/${own}, where the lock goes. Move it into the folders it is for, so the lock can run first.`);
  mkdirSync(functions, { recursive: true });
  writeFileSync(join(functions, '_middleware.js'), LOCK);
  writeFileSync(join(site, '_routes.json'), ROUTES);
  return readdirSync(site, { recursive: true, encoding: 'utf8' }).filter(file => statSync(join(site, file)).isFile());
}

const TRIES = 60;

export async function checkLock(base: string, paths: string[], fetcher: typeof fetch, sleep: (ms: number) => Promise<void>): Promise<void> {
  for (const path of paths) {
    for (let tried = 1; ; tried += 1) {
      const status = await fetcher(`${base}${path}`, { redirect: 'manual' }).then(answer => answer.status, () => null);
      const verdict = lockVerdict(status);
      if (verdict === 'locked') break;
      if (verdict === 'open') throw new Error(`NOT LOCKED: ${base}${path} answered ${status} without a password. Delete this deployment in Cloudflare, then find out why.`);
      if (tried === TRIES) throw new Error(`${base}${path} answered ${status ?? 'nothing'}, so the lock was not confirmed. A new project's address can take several minutes. Run this again.`);
      await sleep(3000);
    }
  }
}

export async function stagingCommand(what: string | undefined, env: Env = process.env, options: StagingOptions = {}): Promise<void> {
  if (what === 'password') {
    if (options.tty ?? process.stdout.isTTY) throw new Error('This prints a password, so pipe it: ayr staging password | secrets put <client>/staging');
    process.stdout.write(`${PASSWORD}=${newPassword()}\n`);
  } else if (what === 'setup') console.log(await setup(env, options));
  else if (what === 'deploy') console.log(await deploy(env, options));
  else throw new Error(USAGE);
}
