'use client';

import { useParams } from 'next/navigation';
import { TransactionReport } from '@/components/admin/transaction-report';

/**
 * `/admin/transactions/:id` — read-only support report for one child sale.
 *
 * The inner report is keyed by the route id so switching between records
 * mounts a fresh poll state instead of showing the previous transaction while
 * the next dossier loads.
 */
export default function AdminTransactionReportPage() {
  const params = useParams<{ id: string }>();
  const id = typeof params?.id === 'string' ? params.id : '';
  return <TransactionReport key={id} transactionId={id} />;
}
