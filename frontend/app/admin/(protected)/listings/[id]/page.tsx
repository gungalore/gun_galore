'use client';

/**
 * /admin/listings/[id] — Admin Support's listing case file.
 *
 * A read-only page in the Warden console. The data is the admin-only
 * `GET /admin/listings/:id/dossier` (AdminJwtGuard), polled slowly so an
 * operator watching a live auction sees state changes without a refresh.
 *
 * A 404 is treated as "not found" — the API's NotFoundException is the only
 * reliable signal that the listing does not exist — while every other failure
 * keeps the error + retry state visible. `useAdminPoll` keeps the last good
 * dossier on a dropped poll; this page never renders a blank screen while
 * that happens.
 */

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import {
  ListingReport,
  ListingReportError,
  ListingReportNotFound,
  ListingReportSkeleton,
} from '@/components/admin/listing-report';
import type { AdminListingDossier } from '@/components/admin/listing-report-types';
import { AdminApiError, adminFetch } from '@/lib/admin-api';
import { useAdminPoll } from '@/lib/use-admin-poll';

const POLL_MS = 60_000;

export default function AdminListingReportPage() {
  const params = useParams<{ id: string }>();
  const rawParam = params?.id;
  const rawId = Array.isArray(rawParam) ? (rawParam[0] ?? '') : (rawParam ?? '');
  let id = rawId;
  try {
    id = decodeURIComponent(rawId);
  } catch {
    /* keep the raw segment if it was not valid percent-encoding */
  }

  const [notFound, setNotFound] = useState(false);
  const [notFoundId, setNotFoundId] = useState(id);

  // A navigation to a different listing must not inherit the previous 404.
  useEffect(() => {
    setNotFound(false);
  }, [id]);

  const dossier = useAdminPoll<AdminListingDossier>(
    async () => {
      try {
        const data = await adminFetch<AdminListingDossier>(
          `/admin/listings/${encodeURIComponent(id)}/dossier`,
        );
        setNotFound(false);
        return data;
      } catch (err) {
        if (err instanceof AdminApiError && err.status === 404) {
          setNotFoundId(id);
          setNotFound(true);
        } else {
          setNotFound(false);
        }
        throw err;
      }
    },
    POLL_MS,
    [id],
  );

  // Last good data wins over a later error: a dropped poll must not blank a
  // case file the operator is reading.
  const data = dossier.data;
  if (data && data.listing) {
    return <ListingReport dossier={data} />;
  }

  if (notFound) {
    return <ListingReportNotFound listingId={notFoundId} />;
  }

  if (dossier.error) {
    return <ListingReportError message={dossier.error} onRetry={dossier.refresh} />;
  }

  return <ListingReportSkeleton />;
}
