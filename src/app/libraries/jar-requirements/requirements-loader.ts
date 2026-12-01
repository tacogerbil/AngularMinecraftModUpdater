import { toProxiedUrl } from '../cdn-proxy';
import { readJarRequirements } from './jar-requirements';
import { requirementLines, RequirementLine } from './requirements-label';

/** What the requirements panel shows for one jar. */
export type RequirementsState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ok'; lines: RequirementLine[] };

/**
 * Downloads a jar and reads what it declares it needs. CurseForge CDN URLs
 * go through the same-origin proxy. Never throws; failures come back as an
 * `error` state with one short message.
 *
 * @param url The jar's download URL.
 * @param fetchFn The fetch to use (injectable for tests).
 */
export async function loadRequirements(
  url: string,
  fetchFn: typeof fetch = (input, init) => fetch(input, init)
): Promise<RequirementsState> {
  try {
    const response = await fetchFn(toProxiedUrl(url));
    if (!response.ok) {
      return {
        status: 'error',
        message: `Download failed (${response.status}).`
      };
    }
    const req = await readJarRequirements(await response.arrayBuffer());
    if (!req) {
      return {
        status: 'error',
        message: 'No metadata file found in this jar.'
      };
    }
    return { status: 'ok', lines: requirementLines(req) };
  } catch {
    return { status: 'error', message: 'Could not read this file.' };
  }
}
