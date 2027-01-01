// Member-initiated bug reports. Multipart (category + description + optional
// screenshot) POSTed to POST /bugs/report. The browser sets the multipart
// boundary, so callers must NOT add a Content-Type header.

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

/** Optional translator bound to the `SharedHelperLabels` namespace. */
export type BugReportTranslate = (
  key: string,
  values?: Record<string, string | number>,
) => string;

export interface BugReportInput {
  /** Bug report or suggestion. Defaults to a bug report server-side. */
  kind?: 'BUG' | 'SUGGESTION';
  category: string;
  description: string;
  /** The page the member was on when they reported it. */
  url?: string;
  screenshot?: File | null;
  /** Optional reply address when the reporter is signed out. */
  email?: string;
  /** Bot trap: must stay empty. */
  honeypot?: string;
  /** Milliseconds between the form mounting and Send; server enforces a floor. */
  elapsedMs?: number;
}

export interface BugReportResult {
  received: boolean;
}

export async function submitBugReport(
  input: BugReportInput,
  token: string | null,
  translate?: BugReportTranslate,
): Promise<BugReportResult> {
  const form = new FormData();
  if (input.kind) form.append('kind', input.kind);
  form.append('category', input.category);
  form.append('description', input.description);
  if (input.url) form.append('url', input.url);
  if (input.screenshot) form.append('screenshot', input.screenshot);
  if (input.email) form.append('email', input.email);
  if (input.honeypot !== undefined) form.append('honeypot', input.honeypot);
  if (input.elapsedMs !== undefined) {
    form.append('elapsedMs', String(input.elapsedMs));
  }

  const controller = new AbortController();
  // A report may include a screenshot; without a bound the browser can hang on
  // a dead mobile connection until it eventually reports Safari's opaque
  // "Load failed". 30s is long enough for a slow upload, short enough to tell
  // the member what happened while their text is still on screen.
  const timer = setTimeout(() => controller.abort(), 30_000);
  let res: Response;
  try {
    res = await fetch(`${API_URL}/bugs/report`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: form,
      signal: controller.signal,
    });
  } catch (err) {
    if (controller.signal.aborted) {
      throw new Error(
        translate
          ? translate('bugReportTimeout')
          : 'The report took too long to send. Your text is still here — check your connection and try again.',
      );
    }
    throw new Error(
      translate
        ? translate('bugReportUnreachable')
        : 'Could not reach our server. Check your connection and try again — your text is still here.',
    );
  } finally {
    clearTimeout(timer);
  }

  const data = (await res.json().catch(() => ({}))) as {
    message?: string;
  };
  if (!res.ok) {
    throw new Error(
      data?.message ??
        (translate
          ? translate('bugReportSendFailed', { status: res.status })
          : `Could not send your report (${res.status}).`),
    );
  }
  return data as BugReportResult;
}
