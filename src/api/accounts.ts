const separateApiBase = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '');
const sameOrigin = import.meta.env.MODE === 'render';
const apiBase = sameOrigin ? '' : separateApiBase;
export const accountsConfigured = sameOrigin || Boolean(apiBase);

export class ApiError extends Error {
  constructor(public readonly status: number, message: string) { super(message); }
}

export function accountUrl(path: string) {
  if (!accountsConfigured) throw new ApiError(503, 'Company accounts are unavailable in this build.');
  return `${apiBase}/api/account${path}`;
}

export async function accountApi<T = void>(path: string, options?: { method: 'POST' | 'PATCH' | 'DELETE'; body?: object }): Promise<T> {
  const url = accountUrl(path);
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: 'include', method: options?.method,
      signal: path === '/me' && !options ? AbortSignal.timeout(15000) : undefined,
      headers: options?.body ? { 'Content-Type': 'application/json' } : undefined,
      body: options?.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(503, 'Cannot reach the account service. Check your connection and retry.');
  }
  if ((path === '/me' || path === '/login') && response.status >= 500) throw new ApiError(response.status, 'The account service is temporarily unavailable. Please retry shortly.');
  if (path === '/me' && !options && response.ok && !response.headers.get('content-type')?.includes('application/json')) {
    throw new ApiError(502, 'The account service returned an unexpected response. Check the API address and retry.');
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiError(response.status, body?.error ?? 'The account request failed.');
  }
  return (response.headers.get('content-type')?.includes('application/json') ? response.json() : undefined) as T;
}

export const companyRoles = ['administrator', 'manager', 'developer', 'viewer'] as const;
export type CompanyRole = typeof companyRoles[number];

export interface Profile {
  user: { id: string; first_name: string; last_name: string; email: string; job_title: string };
  memberships: { id: string; name: string; role: CompanyRole }[];
}

export function destination({ memberships }: Profile) {
  return memberships.length === 1 ? `/company/${memberships[0].id}` : '/account/profile';
}
