import { INVOICE_STATUS_LABELS, invoiceParties } from '@equime/shared';
import { useState } from 'react';

import { Alert } from '@/components/ui/alert.jsx';
import { Badge } from '@/components/ui/badge.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Dialog } from '@/components/ui/dialog.jsx';
import { QueryState } from '@/components/ui/query-state.jsx';
import { downloadInvoicePdf } from '@/features/billing/api.js';

const currency = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

const STATUS_VARIANT = {
  draft: 'default',
  sent: 'info',
  paid: 'success',
  overdue: 'danger',
  cancelled: 'danger',
};

/** @param {string | Date | null | undefined} value */
function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('fr-FR');
}

/**
 * Détail lisible d'une facture (lignes, totaux, dates, statut).
 *
 * @param {{
 *   open: boolean,
 *   onClose: () => void,
 *   invoice?: object | null,
 *   isPending?: boolean,
 *   isError?: boolean,
 *   error?: { message?: string } | null,
 *   onRetry?: () => void,
 *   showFamily?: boolean,
 *   pdfPath?: string | null,
 *   onPay?: (() => void) | null,
 *   payLoading?: boolean,
 *   pendingInstallmentId?: string | null,
 *   history?: import('react').ReactNode,
 * }} props
 */
export function InvoiceDetailDialog({
  open,
  onClose,
  invoice,
  isPending = false,
  isError = false,
  error = null,
  onRetry,
  showFamily = false,
  pdfPath = null,
  onPay = null,
  payLoading = false,
  pendingInstallmentId = null,
  onPayInstallment,
  history,
}) {
  const [downloading, setDownloading] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const parties = invoiceParties(invoice);
  const familyName =
    [parties.recipient.firstName, parties.recipient.lastName].filter(Boolean).join(' ') || '—';

  async function handleDownload() {
    if (!invoice?.number || !pdfPath) return;
    setPdfError('');
    setDownloading(true);
    try {
      const safe = String(invoice.number).replace(/[^\w.-]+/g, '_');
      await downloadInvoicePdf(pdfPath, `facture-${safe}.pdf`);
    } catch (err) {
      setPdfError(err?.message ?? 'Téléchargement du PDF impossible');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={invoice?.number ?? 'Facture'}
      className="max-w-xl"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            Fermer
          </Button>
          {onPay ? (
            <Button type="button" variant="secondary" loading={payLoading} onClick={onPay}>
              Payer
            </Button>
          ) : null}
          {invoice && pdfPath ? (
            <Button type="button" loading={downloading} onClick={handleDownload}>
              Télécharger le PDF
            </Button>
          ) : null}
        </>
      }
    >
      <QueryState isPending={isPending} isError={isError} error={error} onRetry={onRetry}>
        {invoice ? (
          <div className="space-y-4 text-on-card">
            {parties.warning ? <Alert variant="info">{parties.warning}</Alert> : null}
            {pdfError ? (
              <p role="alert" className="font-sans text-sm text-danger">
                {pdfError}
              </p>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={STATUS_VARIANT[invoice.status] ?? 'default'}>
                {INVOICE_STATUS_LABELS[invoice.status] ?? invoice.status}
              </Badge>
              <p className="font-sans text-sm font-semibold">
                {currency.format((invoice.totalCents ?? 0) / 100)}
              </p>
            </div>

            <dl className="grid gap-2 sm:grid-cols-2">
              {invoice.refund ? (
                <div className="sm:col-span-2">
                  <dt className="text-xs uppercase tracking-wide text-muted-on-card">
                    Remboursement manuel enregistré
                  </dt>
                  <dd>
                    {currency.format(invoice.refund.amountCents / 100)} le{' '}
                    {new Date(invoice.refund.occurredOn).toLocaleDateString('fr-FR', {
                      timeZone: 'UTC',
                    })}{' '}
                    · {invoice.refund.reference}
                  </dd>
                </div>
              ) : null}
              {showFamily || parties.mode !== 'draft' ? (
                <div>
                  <dt className="text-xs uppercase tracking-wide text-muted-on-card">
                    Destinataire à l’émission
                  </dt>
                  <dd className="wrap-anywhere">{familyName}</dd>
                  <dd className="wrap-anywhere">
                    {parties.recipient.billingAddressOpposed
                      ? 'Adresse omise à la demande du client'
                      : (parties.recipient.address ?? 'Adresse non renseignée à l’émission')}
                  </dd>
                </div>
              ) : null}
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted-on-card">Émise le</dt>
                <dd>{formatDate(invoice.issuedAt)}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-muted-on-card">Échéance</dt>
                <dd>{formatDate(invoice.dueAt)}</dd>
              </div>
              {invoice.paidAt ? (
                <div>
                  <dt className="text-xs uppercase tracking-wide text-muted-on-card">Payée le</dt>
                  <dd>{formatDate(invoice.paidAt)}</dd>
                </div>
              ) : null}
            </dl>

            {invoice.installments?.length ? (
              <section aria-label="Échéancier" className="space-y-2">
                <h3 className="font-sans font-semibold">Échéancier</h3>
                <p className="text-sm text-muted-on-card">
                  Reste à régler :{' '}
                  {currency.format(
                    invoice.installments
                      .filter((item) => !item.paidAt)
                      .reduce((sum, item) => sum + item.amountCents, 0) / 100
                  )}
                </p>
                <ol className="space-y-2">
                  {invoice.installments.map((item, index) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-on-card p-3"
                    >
                      <div>
                        <p className="text-sm">
                          Échéance {index + 1} — {formatDate(item.dueOn)}
                        </p>
                        <p className="text-sm font-semibold">
                          {currency.format(item.amountCents / 100)}
                        </p>
                        {item.paidAt ? (
                          <p className="text-sm text-muted-on-card">
                            Réglée le {formatDate(item.paidAt)}
                          </p>
                        ) : null}
                      </div>
                      {!item.paidAt && onPayInstallment ? (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={payLoading || item.id === pendingInstallmentId}
                          onClick={() => onPayInstallment(item.id)}
                        >
                          Payer l’échéance {index + 1}
                        </Button>
                      ) : null}
                    </li>
                  ))}
                </ol>
              </section>
            ) : null}

            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left">
                <caption className="sr-only">Lignes de la facture {invoice.number}</caption>
                <thead>
                  <tr className="border-b border-border-on-card text-xs uppercase tracking-wide text-muted-on-card">
                    <th scope="col" className="py-2 pr-3 font-sans font-semibold">
                      Libellé
                    </th>
                    <th scope="col" className="py-2 px-2 text-right font-sans font-semibold">
                      Qté
                    </th>
                    <th scope="col" className="py-2 px-2 text-right font-sans font-semibold">
                      Prix unit.
                    </th>
                    <th scope="col" className="py-2 pl-2 text-right font-sans font-semibold">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {(invoice.items ?? []).map((item) => (
                    <tr key={item.id} className="border-b border-border-on-card">
                      <td className="py-2 pr-3">{item.label}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{item.quantity}</td>
                      <td className="py-2 px-2 text-right tabular-nums">
                        {currency.format(item.unitCents / 100)}
                      </td>
                      <td className="py-2 pl-2 text-right tabular-nums">
                        {currency.format(item.totalCents / 100)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" colSpan={3} className="pt-3 text-right font-sans font-semibold">
                      Total TTC
                    </th>
                    <td className="pt-3 pl-2 text-right font-sans font-semibold tabular-nums">
                      {currency.format((invoice.totalCents ?? 0) / 100)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            {history}
          </div>
        ) : null}
      </QueryState>
    </Dialog>
  );
}
