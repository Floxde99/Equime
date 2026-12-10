import {
  createDiscountRuleSchema,
  createInvoiceSchema,
  createSubscriptionPlanSchema,
  INVOICE_STATUS_LABELS,
} from '@equime/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useFieldArray, useForm, useWatch } from 'react-hook-form';

import { Alert } from '@/components/ui/alert.jsx';
import { Badge } from '@/components/ui/badge.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Card } from '@/components/ui/card.jsx';
import { EmptyState } from '@/components/ui/empty-state.jsx';
import { Field } from '@/components/ui/field.jsx';
import { Input } from '@/components/ui/input.jsx';
import { PageHeader } from '@/components/ui/page-header.jsx';
import { QueryState } from '@/components/ui/query-state.jsx';
import { Select } from '@/components/ui/select.jsx';
import { fetchMembers } from '@/features/admin/api.js';
import {
  createDiscountRule,
  createInvoice,
  createSubscriptionPlan,
  downloadInvoicesCsv,
  fetchAdminInvoice,
  fetchAdminInvoices,
  fetchDiscountRules,
  fetchSubscriptionPlans,
  remindInvoice,
  sendInvoice,
} from '@/features/billing/api.js';
import { AdminSeasonPanel } from '@/features/billing/components/AdminSeasonPanel.jsx';
import { CheckoutAttemptPanel } from '@/features/billing/components/CheckoutAttemptPanel.jsx';
import { CheckoutRecoveryHistory } from '@/features/billing/components/CheckoutRecoveryHistory.jsx';
import { FinancialMovementExportCard } from '@/features/billing/components/FinancialMovementExportCard.jsx';
import { InvoiceDetailDialog } from '@/features/billing/components/InvoiceDetailDialog.jsx';
import { InvoiceHistory } from '@/features/billing/components/InvoiceHistory.jsx';
import { blankToUndefined } from '@/lib/formValues.js';
import { parseEuroInput } from '@/lib/money.js';

const currency = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const STATUS_VARIANT = {
  draft: 'default',
  sent: 'info',
  paid: 'success',
  overdue: 'danger',
  cancelled: 'danger',
};

const PLAN_DEFAULTS = {
  name: '',
  sessionsPerWeek: 1,
};

const RULE_DEFAULTS = {
  label: '',
  percentage: 10,
  minRiders: 2,
};

const INVOICE_DEFAULTS = {
  familyId: '',
  dueAt: '',
  items: [{ label: '', quantity: 1, unitCents: 0 }],
};

const resolveInvoice = zodResolver(createInvoiceSchema);

export function AdminBillingPage() {
  const qc = useQueryClient();
  const [openInvoiceId, setOpenInvoiceId] = useState(null);
  const planForm = useForm({
    resolver: zodResolver(createSubscriptionPlanSchema),
    defaultValues: PLAN_DEFAULTS,
  });
  const ruleForm = useForm({
    resolver: zodResolver(createDiscountRuleSchema),
    defaultValues: RULE_DEFAULTS,
  });
  const invoiceForm = useForm({
    resolver: (values, context, options) =>
      resolveInvoice(
        {
          ...values,
          items: values.items.map((item) => ({
            ...item,
            unitCents: parseEuroInput(item.unitCents),
          })),
        },
        context,
        options
      ),
    defaultValues: INVOICE_DEFAULTS,
  });
  const invoiceItems = useFieldArray({ control: invoiceForm.control, name: 'items' });
  const itemsValues = useWatch({ control: invoiceForm.control, name: 'items' }) ?? [];
  const invoiceTotal = itemsValues.reduce(
    (sum, item) => sum + (Number(item.quantity) || 0) * (parseEuroInput(item.unitCents) || 0),
    0
  );
  const membersQuery = useQuery({ queryKey: ['members'], queryFn: fetchMembers });
  const families = (membersQuery.data ?? []).filter(
    (member) => member.role === 'client' && member.family?.id
  );

  const { data: plans = [] } = useQuery({
    queryKey: ['subscription-plans'],
    queryFn: fetchSubscriptionPlans,
  });
  const { data: rules = [] } = useQuery({
    queryKey: ['discount-rules'],
    queryFn: fetchDiscountRules,
  });
  const {
    data: invoices = [],
    isPending: invoicesPending,
    isError: invoicesError,
    error: invoicesQueryError,
    refetch: refetchInvoices,
  } = useQuery({ queryKey: ['admin-invoices'], queryFn: fetchAdminInvoices });
  const listInvoice = invoices.find((invoice) => invoice.id === openInvoiceId);
  const {
    data: invoiceDetail,
    isPending: detailPending,
    isError: detailError,
    error: detailQueryError,
    refetch: refetchDetail,
  } = useQuery({
    queryKey: ['admin-invoice', openInvoiceId],
    queryFn: () => fetchAdminInvoice(openInvoiceId),
    enabled: Boolean(openInvoiceId),
    placeholderData: listInvoice,
  });
  const openInvoice = invoiceDetail ?? listInvoice;

  const refreshBilling = () => {
    qc.invalidateQueries({ queryKey: ['subscription-plans'] });
    qc.invalidateQueries({ queryKey: ['discount-rules'] });
    qc.invalidateQueries({ queryKey: ['admin-invoices'] });
    qc.invalidateQueries({ queryKey: ['admin-invoice'] });
    qc.invalidateQueries({ queryKey: ['admin-invoice-history'] });
  };

  const planMutation = useMutation({
    mutationFn: createSubscriptionPlan,
    onSuccess: () => {
      planForm.reset(PLAN_DEFAULTS);
      refreshBilling();
    },
  });
  const ruleMutation = useMutation({
    mutationFn: createDiscountRule,
    onSuccess: () => {
      ruleForm.reset(RULE_DEFAULTS);
      refreshBilling();
    },
  });
  const invoiceMutation = useMutation({
    mutationFn: createInvoice,
    onSuccess: () => {
      invoiceForm.reset(INVOICE_DEFAULTS);
      refreshBilling();
    },
  });
  const sendMutation = useMutation({ mutationFn: sendInvoice, onSuccess: refreshBilling });
  const remindMutation = useMutation({ mutationFn: remindInvoice, onSuccess: refreshBilling });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Administration"
        title="Facturation & engagements"
        description="Gérez les formules, les réductions et le suivi des factures."
      />

      <AdminSeasonPanel />

      <CheckoutAttemptPanel />

      <CheckoutRecoveryHistory />

      <div className="grid gap-6 xl:grid-cols-3">
        <Card title="Nouvelle formule">
          <form
            className="space-y-3"
            noValidate
            onSubmit={planForm.handleSubmit((values) => planMutation.mutate(values))}
          >
            {planMutation.isError ? <Alert>{planMutation.error.message}</Alert> : null}
            <Field label="Nom" htmlFor="plan-name" error={planForm.formState.errors.name?.message}>
              <Input
                id="plan-name"
                invalid={!!planForm.formState.errors.name}
                {...planForm.register('name')}
              />
            </Field>
            <p className="font-sans text-sm text-muted-on-card">
              Le tarif et les droits sont définis par saison, dans le calendrier ci-dessus.
            </p>
            <Field
              label="Séances / semaine"
              htmlFor="plan-sessions"
              error={planForm.formState.errors.sessionsPerWeek?.message}
            >
              <Input
                id="plan-sessions"
                type="number"
                invalid={!!planForm.formState.errors.sessionsPerWeek}
                {...planForm.register('sessionsPerWeek')}
              />
            </Field>
            <Button type="submit" loading={planMutation.isPending}>
              Enregistrer
            </Button>
          </form>
        </Card>

        <Card title="Nouvelle réduction">
          <form
            className="space-y-3"
            noValidate
            onSubmit={ruleForm.handleSubmit((values) => ruleMutation.mutate(values))}
          >
            {ruleMutation.isError ? <Alert>{ruleMutation.error.message}</Alert> : null}
            <Field
              label="Libellé"
              htmlFor="rule-label"
              error={ruleForm.formState.errors.label?.message}
            >
              <Input
                id="rule-label"
                invalid={!!ruleForm.formState.errors.label}
                {...ruleForm.register('label')}
              />
            </Field>
            <Field
              label="Pourcentage"
              htmlFor="rule-percentage"
              error={ruleForm.formState.errors.percentage?.message}
            >
              <Input
                id="rule-percentage"
                type="number"
                invalid={!!ruleForm.formState.errors.percentage}
                {...ruleForm.register('percentage')}
              />
            </Field>
            <Field
              label="Min. cavaliers"
              htmlFor="rule-min-riders"
              error={ruleForm.formState.errors.minRiders?.message}
            >
              <Input
                id="rule-min-riders"
                type="number"
                invalid={!!ruleForm.formState.errors.minRiders}
                {...ruleForm.register('minRiders')}
              />
            </Field>
            <Button type="submit" loading={ruleMutation.isPending}>
              Enregistrer
            </Button>
          </form>
        </Card>

        <Card title="Facture ponctuelle">
          <form
            className="space-y-3"
            noValidate
            onSubmit={invoiceForm.handleSubmit((values) => invoiceMutation.mutate(values))}
          >
            {invoiceMutation.isError ? <Alert>{invoiceMutation.error.message}</Alert> : null}
            {invoiceMutation.isSuccess ? (
              <Alert variant="success">
                Brouillon créé. Vérifiez ses lignes puis envoyez-le à la famille.
              </Alert>
            ) : null}
            <p className="font-sans text-sm text-muted-on-card">
              Pour un forfait de cours, utilisez « Engagements » dans la fiche famille. Une facture
              ponctuelle n’accorde aucune séance.
            </p>
            <QueryState
              isPending={membersQuery.isPending}
              isError={membersQuery.isError}
              error={membersQuery.error}
              onRetry={membersQuery.refetch}
            >
              <Field
                label="Famille"
                htmlFor="invoice-family-id"
                error={invoiceForm.formState.errors.familyId?.message}
              >
                <Select
                  id="invoice-family-id"
                  aria-invalid={!!invoiceForm.formState.errors.familyId}
                  {...invoiceForm.register('familyId')}
                  options={[
                    { value: '', label: 'Choisir une famille' },
                    ...families.map((member) => ({
                      value: member.family.id,
                      label: member.firstName + ' ' + member.lastName + ' · ' + member.email,
                    })),
                  ]}
                />
              </Field>
            </QueryState>
            {invoiceItems.fields.map((item, index) => (
              <fieldset
                key={item.id}
                className="space-y-2 rounded-lg border border-border-on-card p-3"
              >
                <legend className="font-sans text-sm">Prestation {index + 1}</legend>
                <Field
                  label="Libellé"
                  htmlFor={'invoice-label-' + index}
                  error={invoiceForm.formState.errors.items?.[index]?.label?.message}
                >
                  <Input
                    id={'invoice-label-' + index}
                    {...invoiceForm.register('items.' + index + '.label')}
                  />
                </Field>
                <Field
                  label="Quantité"
                  htmlFor={'invoice-quantity-' + index}
                  error={invoiceForm.formState.errors.items?.[index]?.quantity?.message}
                >
                  <Input
                    id={'invoice-quantity-' + index}
                    type="number"
                    min="1"
                    {...invoiceForm.register('items.' + index + '.quantity')}
                  />
                </Field>
                <Field
                  label="Prix unitaire TTC (€)"
                  htmlFor={'invoice-unit-' + index}
                  error={invoiceForm.formState.errors.items?.[index]?.unitCents?.message}
                >
                  <Input
                    id={'invoice-unit-' + index}
                    inputMode="decimal"
                    {...invoiceForm.register('items.' + index + '.unitCents')}
                  />
                </Field>
                {invoiceItems.fields.length > 1 ? (
                  <Button type="button" variant="ghost" onClick={() => invoiceItems.remove(index)}>
                    Retirer la prestation {index + 1}
                  </Button>
                ) : null}
              </fieldset>
            ))}
            {invoiceForm.formState.errors.items?.message ? (
              <Alert>{invoiceForm.formState.errors.items.message}</Alert>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              disabled={invoiceItems.fields.length >= 100}
              onClick={() => invoiceItems.append({ label: '', quantity: 1, unitCents: 0 })}
            >
              Ajouter une prestation
            </Button>
            <p className="font-sans text-sm font-semibold">
              Total TTC : {currency.format(invoiceTotal / 100)}
            </p>
            <Field
              label="Échéance"
              htmlFor="invoice-due-at"
              error={invoiceForm.formState.errors.dueAt?.message}
            >
              <Input
                id="invoice-due-at"
                type="date"
                invalid={!!invoiceForm.formState.errors.dueAt}
                {...invoiceForm.register('dueAt', { setValueAs: blankToUndefined })}
              />
            </Field>
            <Button type="submit" loading={invoiceMutation.isPending}>
              Générer
            </Button>
          </form>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="Formules actives">
          <ul className="space-y-3">
            {plans.map((plan) => (
              <li key={plan.id} className="rounded-xl border border-border-on-card bg-paper p-3">
                <p className="font-sans text-sm font-semibold text-text">{plan.name}</p>
                <p className="font-sans text-sm text-muted">
                  {plan.sessionsPerWeek} séance(s)/semaine
                </p>
              </li>
            ))}
          </ul>
        </Card>

        <Card title="Règles de réduction">
          <ul className="space-y-3">
            {rules.map((rule) => (
              <li key={rule.id} className="rounded-xl border border-border-on-card bg-paper p-3">
                <p className="font-sans text-sm font-semibold text-text">{rule.label}</p>
                <p className="font-sans text-sm text-muted">
                  -{rule.percentage}% dès {rule.minRiders ?? 0} cavalier(s)
                </p>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <InvoiceExportCard />

      <FinancialMovementExportCard />

      <Card title="Factures">
        {sendMutation.isError ? <Alert>{sendMutation.error.message}</Alert> : null}
        <QueryState
          isPending={invoicesPending}
          isError={invoicesError}
          error={invoicesQueryError}
          onRetry={refetchInvoices}
        >
          {invoices.length === 0 ? (
            <EmptyState title="Aucune facture. Générez un brouillon puis envoyez-le à la famille." />
          ) : (
            <ul className="space-y-3">
              {invoices.map((invoice) => (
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
                      {invoice.family.user.firstName} {invoice.family.user.lastName} ·{' '}
                      {currency.format(invoice.totalCents / 100)}
                    </p>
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
                    {invoice.status === 'draft' ? (
                      <Button
                        type="button"
                        variant="secondary"
                        loading={sendMutation.isPending}
                        onClick={() => sendMutation.mutate(invoice.id)}
                      >
                        Envoyer
                      </Button>
                    ) : null}
                    {invoice.status === 'sent' || invoice.status === 'overdue' ? (
                      <Button
                        type="button"
                        variant="ghost"
                        loading={remindMutation.isPending}
                        onClick={() => remindMutation.mutate(invoice.id)}
                      >
                        Relancer
                      </Button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </QueryState>
      </Card>

      <InvoiceDetailDialog
        open={Boolean(openInvoiceId)}
        onClose={() => setOpenInvoiceId(null)}
        invoice={openInvoice}
        isPending={Boolean(openInvoiceId) && !openInvoice && detailPending}
        isError={Boolean(openInvoiceId) && !openInvoice && detailError}
        error={detailQueryError}
        onRetry={refetchDetail}
        showFamily
        history={
          openInvoice ? <InvoiceHistory key={openInvoice.id} invoiceId={openInvoice.id} /> : null
        }
        pdfPath={openInvoice ? `/admin/invoices/${openInvoice.id}/pdf` : null}
      />
    </div>
  );
}

/** @param {Date} date */
function isoDay(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Export comptable CSV (HT, TVA, TTC) des factures émises : à transmettre au
 * comptable du club ou à sa plateforme de facturation électronique (ADR 010).
 */
function InvoiceExportCard() {
  const today = new Date();
  const [from, setFrom] = useState(
    isoDay(new Date(Date.UTC(today.getFullYear(), today.getMonth(), 1)))
  );
  const [to, setTo] = useState(isoDay(today));
  const exportMutation = useMutation({ mutationFn: () => downloadInvoicesCsv(from, to) });

  return (
    <Card title="Export comptable">
      <p className="mb-4 font-sans text-sm text-muted">
        Factures émises sur la période, au format CSV (HT, TVA, TTC, paiement), pour le comptable ou
        la plateforme de facturation électronique du club.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Du" htmlFor="export-from">
          <Input
            id="export-from"
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
          />
        </Field>
        <Field label="Au" htmlFor="export-to">
          <Input id="export-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <Button
          type="button"
          variant="secondary"
          disabled={!from || !to}
          loading={exportMutation.isPending}
          onClick={() => exportMutation.mutate()}
        >
          Télécharger le CSV
        </Button>
      </div>
      {exportMutation.isError ? (
        <Alert className="mt-4">{exportMutation.error?.message ?? 'Export impossible'}</Alert>
      ) : null}
    </Card>
  );
}
