'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
// ⚠️ THE SIGN-OUT HALF OF THE SERVICE-WORKER CACHE FIX. The worker no longer
// caches documents or member routes, but caches written by an OLDER deployed
// worker are still on this device — and on a shared phone the next person to
// open the installed app must not inherit the previous member's cached
// /account, /my/orders or notifications HTML. See lib/sw-caching.ts.
import { purgePrivateServiceWorkerCaches } from './sw-caching';
import { writeStartSurfaceCookie } from './start-surface';
import {
  shouldApplyAccountLocale,
  writeLocaleCookie,
} from './preferences-client';
import { hasAfrikaansPrefix, localizePath, stripLocalePrefix } from '@/i18n/config';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

/**
 * The viewer, shaped to match what the app already reads off Clerk's user
 * object so 79 call sites change nothing but their import line.
 *
 * ⚠️ `primaryEmailAddress` is an OBJECT, not a string, and that is not
 * ceremony — every read site is `user.primaryEmailAddress?.emailAddress`, and
 * flattening it here would mean touching all of them to save one field.
 */
export interface Viewer {
  id: string;
  username: string;
  firstName: string | null;
  lastName: string | null;
  imageUrl: string | null;
  hasImage: boolean;
  primaryEmailAddress: {
    emailAddress: string;
    verification: { status: 'verified' | 'unverified' };
  } | null;
  phone: string | null;
  phoneVerified: boolean;
  kycStatus: string;
  profileCompletedAt: string | null;
  sellerTier: string;
  createdAt: string;
  /** Always true — a self-hosted account has no other way in. */
  passwordEnabled: boolean;
  /** Always false. There is no second factor yet; see the note in Settings. */
  twoFactorEnabled: boolean;
  /** Which surface "/" opens on; null = never chosen (the site opens on Community). */
  startSurface: 'MARKETPLACE' | 'AUCTION' | 'COMMUNITY' | null;
  /** Durable interface language; null = never chosen on the account. */
  preferredLocale: 'en' | 'af' | null;
}

interface MeResponse {
  id: string;
  email: string;
  emailVerifiedAt: string | null;
  username: string;
  firstName: string | null;
  lastName: string | null;
  avatarUrl: string | null;
  phone: string | null;
  phoneVerified: boolean;
  kycStatus: string;
  profileCompletedAt: string | null;
  sellerTier: string;
  createdAt: string;
  startSurface: 'MARKETPLACE' | 'AUCTION' | 'COMMUNITY' | null;
  preferredLocale?: 'en' | 'af' | null;
}

function toViewer(me: MeResponse): Viewer {
  return {
    id: me.id,
    username: me.username,
    firstName: me.firstName,
    lastName: me.lastName,
    imageUrl: me.avatarUrl,
    hasImage: !!me.avatarUrl,
    primaryEmailAddress: {
      emailAddress: me.email,
      verification: {
        status: me.emailVerifiedAt ? 'verified' : 'unverified',
      },
    },
    phone: me.phone,
    phoneVerified: me.phoneVerified,
    kycStatus: me.kycStatus,
    profileCompletedAt: me.profileCompletedAt,
    sellerTier: me.sellerTier,
    createdAt: me.createdAt,
    passwordEnabled: true,
    twoFactorEnabled: false,
    startSurface: me.startSurface ?? null,
    preferredLocale:
      me.preferredLocale === 'en' || me.preferredLocale === 'af'
        ? me.preferredLocale
        : null,
  };
}

interface AuthState {
  user: Viewer | null;
  isLoaded: boolean;
  isSignedIn: boolean;
  getToken: () => Promise<string | null>;
  signOut: (opts?: { redirectUrl?: string } | (() => void)) => Promise<void>;
  refresh: () => Promise<void>;
  /** After a sign-in / verify response, adopt the session it returned. */
  adopt: (accessToken: string, expiresAt: string) => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

/**
 * Refresh this long before the access token actually expires, so an in-flight
 * request never races the expiry.
 */
const REFRESH_MARGIN_MS = 60 * 1000;

/**
 * Backoff for a refresh that failed for a reason that is not an auth refusal.
 * Full deploys restart the backend, so a reload during the update window could
 * land on a 502/503 or a dropped connection. Treating that as a dead session
 * flashed the signed-out UI even though the refresh cookie was intact; retry
 * briefly so the session rides the restart out. Never applied to 401/403.
 */
const REFRESH_RETRY_DELAYS_MS = [300, 800, 1600];
const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Viewer | null>(null);
  const [isLoaded, setLoaded] = useState(false);

  // ⚠️ IN MEMORY, NEVER localStorage. The refresh token lives in an httpOnly
  // cookie the page cannot read; keeping the short-lived access token in a
  // ref rather than storage means an XSS has to be present AT THE MOMENT it
  // is used rather than being able to harvest one later.
  const tokenRef = useRef<string | null>(null);
  const expiryRef = useRef<number>(0);
  // One in-flight refresh per tab. Without it, three components calling
  // getToken() on mount fire three rotations and two of them lose the race.
  const inFlight = useRef<Promise<string | null> | null>(null);

  const doRefresh = useCallback(async (): Promise<string | null> => {
    for (let attempt = 0; ; attempt += 1) {
      let retryable = false;
      try {
        const res = await fetch(`${API_URL}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        if (res.ok) {
          const data = (await res.json()) as {
            accessToken?: string;
            expiresAt?: string;
          };
          if (!data.accessToken) {
            // 200 { ok: false } — no refresh cookie to renew from.
            tokenRef.current = null;
            expiryRef.current = 0;
            return null;
          }
          tokenRef.current = data.accessToken;
          expiryRef.current = data.expiresAt
            ? Date.parse(data.expiresAt)
            : Date.now() + 15 * 60 * 1000;
          return data.accessToken;
        }
        if (res.status === 401 || res.status === 403) {
          // The server explicitly refused the session; retrying cannot help.
          tokenRef.current = null;
          expiryRef.current = 0;
          return null;
        }
        // 5xx (deploy restart), 429 (throttle) and other transient statuses
        // fall through to a short backoff.
        retryable = res.status >= 500 || res.status === 429;
      } catch {
        // Network failure mid-restart — transient.
        retryable = true;
      }
      if (!retryable || attempt >= REFRESH_RETRY_DELAYS_MS.length) {
        return null;
      }
      await sleep(REFRESH_RETRY_DELAYS_MS[attempt]);
    }
  }, []);

  const getToken = useCallback(async (): Promise<string | null> => {
    if (tokenRef.current && Date.now() < expiryRef.current - REFRESH_MARGIN_MS) {
      return tokenRef.current;
    }
    if (!inFlight.current) {
      inFlight.current = doRefresh().finally(() => {
        inFlight.current = null;
      });
    }
    return inFlight.current;
  }, [doRefresh]);

  const loadUser = useCallback(async () => {
    const token = await getToken();
    if (!token) {
      setUser(null);
      setLoaded(true);
      return;
    }
    try {
      const res = await fetch(`${API_URL}/auth/me`, {
        credentials: 'include',
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      const viewer = res.ok ? toViewer((await res.json()) as MeResponse) : null;
      setUser(viewer);
      // ⚠️ MIRROR THE START SURFACE INTO THE COOKIE HERE. The redirect itself
      // runs in edge middleware, which cannot read the database, so a member
      // who chose a start page on one device would otherwise land on Community
      // on a new one until something re-wrote the cookie. This is that
      // "something": /auth/me is loaded on every session, so the durable
      // choice follows the member to any device from the first page load.
      // An account choice always wins. When the account has none, keep a valid
      // choice the visitor already made anonymously in this browser instead of
      // clearing it at sign-in.
      if (viewer?.startSurface) {
        writeStartSurfaceCookie(viewer.startSurface);
      }
      // The account's language follows the member to a new device. When the
      // account has no choice, keep whatever this browser already selected.
      // A real URL is the visitor's explicit intent, so only a mismatched
      // locale triggers the move — and never mid-credential-flow.
      if (viewer?.preferredLocale) {
        writeLocaleCookie(viewer.preferredLocale);
        if (typeof window !== 'undefined') {
          const current = window.location.pathname;
          const currentLocale = hasAfrikaansPrefix(current) ? 'af' : 'en';
          if (
            currentLocale !== viewer.preferredLocale &&
            shouldApplyAccountLocale(current)
          ) {
            window.location.assign(
              localizePath(stripLocalePrefix(current), viewer.preferredLocale) +
                window.location.search +
                window.location.hash,
            );
          }
        }
      }
    } catch {
      setUser(null);
    } finally {
      setLoaded(true);
    }
  }, [getToken]);

  useEffect(() => {
    void loadUser();
  }, [loadUser]);

  const adopt = useCallback(
    async (accessToken: string, expiresAt: string) => {
      tokenRef.current = accessToken;
      expiryRef.current = Date.parse(expiresAt);
      await loadUser();
    },
    [loadUser],
  );

  const signOut = useCallback(
    async (opts?: { redirectUrl?: string } | (() => void)) => {
      try {
        await fetch(`${API_URL}/auth/logout`, {
          method: 'POST',
          credentials: 'include',
        });
      } catch {
        // Even if the call fails, drop the local session — the access token
        // expires within fifteen minutes and staying "signed in" on screen
        // after the member asked to leave is the worse failure.
      }
      tokenRef.current = null;
      expiryRef.current = 0;
      setUser(null);
      // Best-effort and awaited before the redirect: a purge that races the
      // navigation may be cut off, leaving the old caches on the device. The
      // helper swallows every failure, so a browser without Cache Storage
      // (private mode, insecure context) still signs out.
      await purgePrivateServiceWorkerCaches();
      if (typeof opts === 'function') {
        opts();
        return;
      }
      window.location.href = opts?.redirectUrl ?? '/';
    },
    [],
  );

  const value = useMemo<AuthState>(
    () => ({
      user,
      isLoaded,
      isSignedIn: !!user,
      getToken,
      signOut,
      refresh: loadUser,
      adopt,
    }),
    [user, isLoaded, getToken, signOut, loadUser, adopt],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

function useAuthContext(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return ctx;
}

/** Drop-in for Clerk's `useAuth()`. */
export function useAuth() {
  const { getToken, isLoaded, isSignedIn, user, signOut } = useAuthContext();
  return { getToken, isLoaded, isSignedIn, userId: user?.id ?? null, signOut };
}

/** Drop-in for Clerk's `useUser()`. */
export function useUser() {
  const { user, isLoaded, isSignedIn } = useAuthContext();
  return { user, isLoaded, isSignedIn };
}

/**
 * Drop-in for Clerk's `useClerk()`.
 *
 * ⚠️ `openUserProfile` is deliberately absent, not stubbed. It opened Clerk's
 * hosted profile modal; there is nothing to open now, and a no-op function
 * would leave a button on Settings that silently does nothing. The call site
 * has to become a link to /profile/edit instead — which is why removing it
 * breaks the build rather than the page.
 */
export function useClerk() {
  const { signOut } = useAuthContext();
  return { signOut };
}

/** Everything the provider exposes, for the few places that need `adopt`. */
export function useSession() {
  return useAuthContext();
}

/**
 * Drop-in for Clerk's `<SignInButton mode="modal">`.
 *
 * There is no modal. It is a link to /sign-in carrying the current path so the
 * member comes back where they were — which is what the modal was for.
 */
export function SignInButton({
  children,
  className,
}: {
  children?: ReactNode;
  mode?: 'modal' | 'redirect';
  className?: string;
}) {
  const [href, setHref] = useState('/sign-in');
  useEffect(() => {
    // Relative-only, and read on the client so it reflects the real path.
    const here = window.location.pathname + window.location.search;
    setHref(`/sign-in?redirect_url=${encodeURIComponent(here)}`);
  }, []);
  return (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
}

/** Sends the viewer to sign-in, preserving where they were. */
export function useRequireSignIn() {
  const router = useRouter();
  return useCallback(
    (path?: string) => {
      const here =
        path ?? window.location.pathname + window.location.search;
      router.push(`/sign-in?redirect_url=${encodeURIComponent(here)}`);
    },
    [router],
  );
}
