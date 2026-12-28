// The locked test site in the client's own Cloudflare account: a second Direct Upload project beside
// production. The lock is added to the copy that deploys, so nothing about it is in the client's site.

import type { ReleaseConfig } from './config.ts';

export const PASSWORD = 'STAGING_PASSWORD';
export const SHORTEST_PASSWORD = 12;

/**
 * functions/_middleware.js on staging. It runs before every other Function, and ROUTES sends it every
 * address, so photos and scripts are locked too. With no password set it answers 503: closed, not open.
 */
export const LOCK = `const digest = async (text) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const same = async (a, b) => { const [x, y] = await Promise.all([digest(a), digest(b)]); return x.reduce((d, v, i) => d | (v ^ y[i]), 0) === 0; };
const given = (request) => {
  const [kind, code] = (request.headers.get('authorization') || '').split(' ');
  if (!/^basic$/i.test(kind) || !code) return '';
  try { const pair = new TextDecoder().decode(Uint8Array.from(atob(code), (c) => c.charCodeAt(0))); return pair.slice(pair.indexOf(':') + 1); } catch { return ''; }
};
export async function onRequest({ request, env, next }) {
  const no = (status, text, more) => new Response(text, { status, headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex', ...more } });
  if (!env.${PASSWORD}) return no(503, 'This test site has no password set, so it stays closed.');
  if (await same(given(request), env.${PASSWORD})) return next();
  return no(401, 'This test site needs its password.', { 'www-authenticate': 'Basic realm="Test site", charset="UTF-8"' });
}
`;

export const ROUTES = `${JSON.stringify({ version: 1, include: ['/*'], exclude: [] })}\n`;

/** A Pages project as Cloudflare's API returns it, as far as staging needs it. */
export interface Project {
  subdomain?: string;
  source?: unknown;
  production_branch?: string;
  deployment_configs?: Partial<Record<'production' | 'preview', EnvironmentConfig>>;
}

interface EnvironmentConfig {
  fail_open?: boolean;
  compatibility_date?: string;
  compatibility_flags?: string[];
  env_vars?: Record<string, { type?: string } | null> | null;
}

const ENVIRONMENTS = ['production', 'preview'] as const;

/** The staging project and address the config names, or an error that says what to add. */
export function stagingTarget(release: ReleaseConfig): { project: string; site: string } {
  if (!release.stagingProject || !release.staging) {
    throw new Error('The client config names no test site. Set release.stagingProject to a Pages project name, such as "clientname-staging", and release.staging to its address, "https://clientname-staging.pages.dev".');
  }
  return { project: release.stagingProject, site: release.staging };
}

/**
 * What setup sends Cloudflare. fail_open is off, so the site stays closed when the account runs out of
 * free Function requests; Cloudflare's default would serve the files without the lock. Previews get the
 * same settings. A new project also takes the live one's compatibility settings, so both run alike.
 */
export function stagingSettings(password: string, live: Project | null): Pick<Project, 'deployment_configs'> {
  const from = live?.deployment_configs?.production;
  const settings = {
    fail_open: false,
    env_vars: { [PASSWORD]: { type: 'secret_text', value: password } },
    ...(from?.compatibility_date ? { compatibility_date: from.compatibility_date } : {}),
    ...(from?.compatibility_flags?.length ? { compatibility_flags: from.compatibility_flags } : {}),
  };
  return { deployment_configs: { production: settings, preview: settings } };
}

/** Why this project can't take a locked deploy, or null. Read before every deploy, since the dashboard can change it. */
export function unlocked(project: Project, name: string, site: string): string | null {
  if (project.source) return `The Pages project ${name} builds from git, which would put up a copy without the lock. Staging needs a Direct Upload project.`;
  if (project.production_branch !== 'main') return `The Pages project ${name} has production branch ${project.production_branch ?? 'none'}, not main.`;
  if (site !== `https://${project.subdomain}`) return `The Pages project ${name} is at https://${project.subdomain}, but release.staging says ${site}. Correct release.staging.`;
  for (const environment of ENVIRONMENTS) {
    const settings = project.deployment_configs?.[environment];
    if (!settings?.env_vars?.[PASSWORD]) return `The Pages project ${name} has no ${PASSWORD} for ${environment}. Run \`ayr staging setup\`.`;
    if (settings.fail_open !== false) return `The Pages project ${name} is set to serve files without the lock when Functions run out (${environment}). Run \`ayr staging setup\`.`;
  }
  return null;
}

/**
 * Where a commit goes: main's tip updates the test site, and a commit on another branch gets that branch's
 * own preview. Anything else is refused, so an old main never replaces a newer one.
 */
export function stagingBranch(head: string, main: string, branch: string): string {
  if (head === main) return 'main';
  if (!branch || branch === 'main') throw new Error('This commit is not main\'s latest. Update main first, or switch to a branch to give it a preview.');
  return branch;
}

/**
 * Addresses to ask for without the password: the home page, and one file of each kind the site ships.
 * `files` are paths inside the deployed folder. Pages reads the underscore files itself and serves none of them.
 */
export function lockProbes(files: string[]): string[] {
  const kinds = new Map<string, string>();
  for (const file of [...files].sort()) {
    const name = file.split('/').at(-1) ?? '';
    const kind = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
    if (kind && !/^_(routes\.json|headers|redirects)$/.test(file) && !kinds.has(kind)) kinds.set(kind, file);
  }
  return ['/', ...[...kinds.values()].map(file => `/${file.split('/').map(encodeURIComponent).join('/')}`)];
}

/** What an answer without the password means. A new address takes a while to answer, so anything unclear is asked again. */
export function lockVerdict(status: number | null): 'locked' | 'open' | 'unclear' {
  if (status === 401) return 'locked';
  return status !== null && status >= 200 && status < 400 ? 'open' : 'unclear';
}
