import { INVOICE_STATUS_LABELS } from '@equime/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';

import { Badge } from '@/components/ui/badge.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Card } from '@/components/ui/card.jsx';
import { EmptyState } from '@/components/ui/empty-state.jsx';
import { PageHeader } from '@/components/ui/page-header.jsx';
import { QueryState } from '@/components/ui/query-state.jsx';
import {
  confirmCheckoutSession,
  createCheckoutSession,
  fetchClientInvoices,
  fetchPaymentConfig,
  payInvoice,
} from '@/features/billing/api.js';
import { InvoiceDetailDialog } from '@/features/billing/components/InvoiceDetailDialog.jsx';
import { PaymentTestBanner } from '@/features/billing/components/PaymentTestBanner.jsx';
import { RiderSessionBalances } from '@/features/billing/components/RiderSessionBalances.jsx';
import { isStripeCheckout } from '@/features/billing/paymentMode.js';
import { STITCH_PHOTOS } from '@/lib/demoPhotos.js';

const currency = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const STATUS_VARIANT = {
  draft: 'default',
  sent: 'info',
  paid: 'success',
  overdue: 'danger',
  cancelled: 'danger',
};

/** Durée maximale du polling de confirmation après retour de Stripe. */
const CONFIRM_POLL_MAX_MS = 2 * 60 * 1000;

function targetPaid(invoice, installmentId) {
  return installmentId
    ? Boolean(invoice?.installments?.find((item) => item.id === installmentId)?.paidAt)
    : invoice?.status === 'paid';
}

function targetFailed(invoice, installmentId) {
  const target = installmentId
    ? invoice?.installments?.find((item) => item.id === installmentId)
    : invoice;
  return Boolean(target?.stripePaymentFailedAt) && !targetPaid(invoice, installmentId);
}

function nextPayment(invoice) {
  const next = invoice.installments?.find((item) => !item.paidAt);
  return {
    invoiceId: invoice.id,
    installmentId: next?.id,
    amountCents: next?.amountCents ?? invoice.totalCents,
  };
}

export function ClientInvoicesPage() {
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const [openInvoiceId, setOpenInvoiceId] = useState(null);
  const confirmAttemptedRef = useRef(null);
  const awaitingConfirm = searchParams.get('paid') === '1';
  const waitingInvoiceId = searchParams.get('invoice');
  const waitingInstallmentId = searchParams.get('installment');
  const [expiredReturn, setExpiredReturn] = useState(null);
  const returnTarget =
    awaitingConfirm && waitingInvoiceId
      ? `${waitingInvoiceId}:${waitingInstallmentId ?? ''}`
      : null;
  const pollTimedOut = Boolean(returnTarget && expiredReturn === returnTarget);

  // Le polling de confirmation est borné : paiement différé, webhook absent ou
  // URL `?paid=1` rouverte depuis l'historique ne doivent pas interroger l'API
  // indéfiniment.
  useEffect(() => {
    if (!returnTarget) return undefined;
    const timer = setTimeout(() => setExpiredReturn(returnTarget), CONFIRM_POLL_MAX_MS);
    return () => clearTimeout(timer);
  }, [returnTarget]);

  const {
    data: paymentConfig,
    isError: paymentConfigError,
    refetch: refetchPaymentConfig,
  } = useQuery({
    queryKey: ['payment-config'],
    queryFn: fetchPaymentConfig,
    staleTime: 60_000,
  });

  const {
    data: invoices = [],
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['client-invoices'],
    queryFn: fetchClientInvoices,
    refetchInterval: (query) => {
      if (!returnTarget || pollTimedOut) return false;
      const target = query.state.data?.find((inv) => inv.id === waitingInvoiceId);
      return target &&
        !targetPaid(target, waitingInstallmentId) &&
        !targetFailed(target, waitingInstallmentId)
        ? 2000
        : false;
    },
  });

  useEffect(() => {
    if (!awaitingConfirm) return;
    qc.invalidateQueries({ queryKey: ['client-invoices'] });
  }, [awaitingConfirm, qc]);

  useEffect(() => {
    if (!awaitingConfirm || !waitingInvoiceId) return;
    const target = invoices.find((inv) => inv.id === waitingInvoiceId);
    if (targetPaid(target, waitingInstallmentId)) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('paid');
          next.set('confirmed', '1');
          return next;
        },
        { replace: true }
      );
    }
  }, [awaitingConfirm, waitingInvoiceId, waitingInstallmentId, invoices, setSearchParams]);

  const visibleInvoices = invoices.filter(
    (invoice) =>
      invoice.status === 'sent' || invoice.status === 'paid' || invoice.status === 'overdue'
  );

  const useStripe = isStripeCheckout(paymentConfig);
  const canPay = !paymentConfigError && (useStripe || paymentConfig?.provider === 'simulated');
  const openInvoice = invoices.find((invoice) => invoice.id === openInvoiceId) ?? null;
  const hasPayableInvoice = visibleInvoices.some(
    (invoice) => invoice.status === 'sent' || invoice.status === 'overdue'
  );

  const confirmCheckoutMutation = useMutation({
    mutationFn: confirmCheckoutSession,
    onSuccess: (data) => {
      const updated = data?.invoice;
      if (updated?.id) {
        qc.setQueryData(['client-invoices'], (prev) => {
          if (!Array.isArray(prev)) return prev;
          return prev.map((inv) => (inv.id === updated.id ? { ...inv, ...updated } : inv));
        });
      }
      void qc.invalidateQueries({ queryKey: ['client-invoices'] });
    },
  });

  useEffect(() => {
    if (!returnTarget || !useStripe || pollTimedOut) return;
    if (isPending) return;
    const target = invoices.find((inv) => inv.id === waitingInvoiceId);
    if (
      !target ||
      targetPaid(target, waitingInstallmentId) ||
      targetFailed(target, waitingInstallmentId)
    )
      return;
    if (confirmAttemptedRef.current === returnTarget) return;
    confirmAttemptedRef.current = returnTarget;
    confirmCheckoutMutation.mutate({
      invoiceId: waitingInvoiceId,
      installmentId: waitingInstallmentId,
    });
    // Intentionally omit mutation object — fire once per invoice id when unpaid after ?paid=1.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see above
  }, [
    returnTarget,
    waitingInvoiceId,
    waitingInstallmentId,
    useStripe,
    pollTimedOut,
    isPending,
    invoices,
  ]);

  const checkoutMutation = useMutation({
    mutationFn: createCheckoutSession,
    onSuccess: (result, target) => {
      if (result?.url) window.location.assign(result.url);
      if (result?.settled) {
        void qc.invalidateQueries({ queryKey: ['client-invoices'] });
        const next = { confirmed: '1', invoice: target.invoiceId };
        if (target.installmentId) next.installment = target.installmentId;
        setSearchParams(next, { replace: true });
      }
    },
  });

  const payMutation = useMutation({
    mutationFn: payInvoice,
    onSuccess: (paid) => {
      qc.invalidateQueries({ queryKey: ['client-invoices'] });
      qc.setQueryData(['client-invoices'], (prev) =>
        prev?.map((invoice) => (invoice.id === paid.id ? paid : invoice))
      );
    },
  });

  const payPending = checkoutMutation.isPending || payMutation.isPending;
  const payVariables = checkoutMutation.isPending
    ? checkoutMutation.variables
    : payMutation.variables;

  function handlePay(target) {
    if (!canPay || isAwaitingPayment(target.invoiceId, target.installmentId)) return;
    if (useStripe) {
      checkoutMutation.mutate(target);
    } else {
      payMutation.mutate(target);
    }
  }

  const waitingInvoice = waitingInvoiceId
    ? invoices.find((inv) => inv.id === waitingInvoiceId)
    : null;
  const justConfirmed =
    searchParams.get('confirmed') === '1' && targetPaid(waitingInvoice, waitingInstallmentId);
  const paymentFailed = awaitingConfirm && targetFailed(waitingInvoice, waitingInstallmentId);
  const confirmStillPending =
    awaitingConfirm &&
    waitingInvoice &&
    !paymentFailed &&
    !targetPaid(waitingInvoice, waitingInstallmentId);
  function isAwaitingPayment(invoiceId, installmentId) {
    return Boolean(
      confirmStillPending &&
      invoiceId === waitingInvoiceId &&
      (installmentId ?? null) === waitingInstallmentId
    );
  }

  async function checkPendingPayment() {
    if (useStripe) {
      await confirmCheckoutMutation
        .mutateAsync({
          invoiceId: waitingInvoiceId,
          installmentId: waitingInstallmentId,
        })
        .catch(() => undefined);
    }
    await refetch();
  }
  const showConfirmPending = confirmStillPending && !pollTimedOut;
  const showConfirmTimedOut = confirmStillPending && pollTimedOut;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Espace famille"
        title="Historique & facturation"
        description="Consultez vos factures familiales, réglez vos échéances et téléchargez vos justificatifs."
      />

      <PaymentTestBanner provider={paymentConfig?.provider} mode={paymentConfig?.mode} />
      {hasPayableInvoice && !canPay ? (
        <div>
          <p role="status" className="font-sans text-sm text-muted">
            {paymentConfigError
              ? 'Impossible de vérifier le paiement en ligne.'
              : paymentConfig?.provider === 'unavailable'
                ? 'Le paiement en ligne est indisponible. Contactez le secrétariat pour régler votre facture.'
                : 'Vérification du paiement en ligne…'}
          </p>
          {paymentConfigError ? (
            <Button type="button" variant="secondary" onClick={() => refetchPaymentConfig()}>
              Réessayer la vérification du paiement
            </Button>
          ) : null}
        </div>
      ) : null}
      {checkoutMutation.error ||
      payMutation.error ||
      (confirmStillPending && confirmCheckoutMutation.error) ? (
        <p role="alert" className="font-sans text-sm text-danger">
          {(checkoutMutation.error ?? payMutation.error ?? confirmCheckoutMutation.error).message}
        </p>
      ) : null}

      {showConfirmPending ? (
        <p role="status" className="font-sans text-sm text-muted">
          Paiement en cours de confirmation… le statut se mettra à jour sous peu.
        </p>
      ) : null}

      {paymentFailed ? (
        <p role="alert" className="font-sans text-sm text-danger">
          Le paiement a échoué. Vous pouvez réessayer depuis la facture.
        </p>
      ) : null}

      {showConfirmTimedOut ? (
        <div className="space-y-2">
          <p role="status" className="font-sans text-sm text-muted">
            Le règlement reste en attente. Vous pouvez vérifier son état ou contacter le
            secrétariat.
          </p>
          <Button
            type="button"
            variant="secondary"
            loading={confirmCheckoutMutation.isPending}
            onClick={checkPendingPayment}
          >
            Vérifier le règlement
          </Button>
        </div>
      ) : null}

      {justConfirmed ? (
        <p role="status" className="font-sans text-sm text-primary">
          Paiement confirmé. Merci !
        </p>
      ) : null}

      <QueryState isPending={isPending} isError={isError} error={error} onRetry={refetch}>
        <div className="grid gap-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
          <div className="space-y-4">
            <Card>
              <p className="font-sans text-xs uppercase tracking-wide text-muted-on-card">
                Droits individuels
              </p>
              <h2 className="mt-2 font-display text-2xl text-on-card">Séances par cavalier</h2>
              <RiderSessionBalances />
            </Card>
            <div className="overflow-hidden rounded-xl">
              {/* Variantes générées par scripts/optimize-images.mjs (docs/eco-conception.md) */}
              <img
                src="/images/ecuries-or-640.webp"
                srcSet={`/images/ecuries-or-640.webp 640w, /images/ecuries-or-960.webp 960w, ${STITCH_PHOTOS.billingStables} 1536w`}
                sizes="(min-width: 1024px) 20rem, 100vw"
                width={640}
                height={427}
                alt=""
                loading="lazy"
                decoding="async"
                className="h-56 w-full object-cover"
              />
            </div>
          </div>
          <Card title="Historique">
            {visibleInvoices.length === 0 ? (
              <EmptyState title="Aucune facture pour le moment." />
            ) : (
              <>
                {/* Information précontractuelle, AVANT le paiement (C. consom. L221-5) */}
                {hasPayableInvoice ? (
                  <p className="mb-4 font-sans text-xs text-muted-on-card">
                    Le paiement vaut acceptation des{' '}
                    <Link to="/cgv" className="underline hover:text-primary">
                      conditions générales de vente
                    </Link>
                    . Les stages et événements à date fixe ne bénéficient pas du droit de
                    rétractation (article L221-28, 12° du Code de la consommation).
                  </p>
                ) : null}
                <ul className="space-y-3">
                  {visibleInvoices.map((invoice) => (
                    <li
                      key={invoice.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-on-card bg-paper p-4"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            className="font-sans text-sm font-semibold text-text underline-offset-4 hover:underline"
                            onClick={() => setOpenInvoiceId(invoice.id)}
                            aria-label={`Ouvrir la facture ${invoice.number}`}
                          >
                            {invoice.number}
                          </button>
                          <Badge variant={STATUS_VARIANT[invoice.status]}>
                            {INVOICE_STATUS_LABELS[invoice.status]}
                          </Badge>
                        </div>
                        <p className="font-sans text-sm text-muted">
                          {invoice.items.map((item) => item.label).join(' · ')}
                        </p>
                        <p className="font-sans text-sm text-text">
                          {currency.format(invoice.totalCents / 100)}
                        </p>
                        {invoice.installments?.length ? (
                          <p className="font-sans text-sm text-muted">
                            {invoice.installments.filter((item) => item.paidAt).length} /{' '}
                            {invoice.installments.length} échéances réglées
                          </p>
                        ) : null}
                      </div>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => setOpenInvoiceId(invoice.id)}
                          aria-label={`Voir la facture ${invoice.number}`}
                        >
                          Voir
                        </Button>
                        {canPay && (invoice.status === 'sent' || invoice.status === 'overdue') ? (
                          <Button
                            type="button"
                            variant="secondary"
                            loading={payPending && payVariables?.invoiceId === invoice.id}
                            disabled={
                              payPending ||
                              isAwaitingPayment(invoice.id, nextPayment(invoice).installmentId)
                            }
                            onClick={() => handlePay(nextPayment(invoice))}
                          >
                            {invoice.installments?.length ? 'Payer l’échéance ' : 'Payer '}
                            {currency.format(nextPayment(invoice).amountCents / 100)}
                          </Button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Card>
        </div>
      </QueryState>

      <InvoiceDetailDialog
        open={Boolean(openInvoice)}
        onClose={() => setOpenInvoiceId(null)}
        invoice={openInvoice}
        pdfPath={openInvoice ? `/client/invoices/${openInvoice.id}/pdf` : null}
        onPay={
          canPay &&
          openInvoice &&
          (openInvoice.status === 'sent' || openInvoice.status === 'overdue') &&
          !isAwaitingPayment(openInvoice.id) &&
          !openInvoice.installments?.length
            ? () => handlePay(nextPayment(openInvoice))
            : undefined
        }
        onPayInstallment={
          canPay && openInvoice && ['sent', 'overdue'].includes(openInvoice.status)
            ? (installmentId) => handlePay({ invoiceId: openInvoice.id, installmentId })
            : undefined
        }
        payLoading={payPending}
        pendingInstallmentId={
          confirmStillPending && openInvoice?.id === waitingInvoiceId ? waitingInstallmentId : null
        }
      />
    </div>
  );
}
