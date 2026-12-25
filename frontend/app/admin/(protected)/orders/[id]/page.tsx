'use client';

import { useParams } from 'next/navigation';
import { OrderReport } from '@/components/admin/order-report';

/**
 * `/admin/orders/:id` — read-only support report for one cart order.
 *
 * The inner report is keyed by the route id so switching between records
 * mounts a fresh poll state rather than briefly showing the previous order's
 * dossier under the new URL.
 */
export default function AdminOrderReportPage() {
  const params = useParams<{ id: string }>();
  const id = typeof params?.id === 'string' ? params.id : '';
  return <OrderReport key={id} orderId={id} />;
}
