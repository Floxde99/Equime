import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';

import { BillingAddressNotice } from './BillingAddressNotice.jsx';

import { Alert } from '@/components/ui/alert.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Card } from '@/components/ui/card.jsx';
import { Field } from '@/components/ui/field.jsx';
import { QueryState } from '@/components/ui/query-state.jsx';
import { Select } from '@/components/ui/select.jsx';
import {
  createRiderContracts,
  fetchPublicSeasons,
  fetchRiderContracts,
  publicSchoolSeasonsKey,
  quoteRiderContracts,
} from '@/features/billing/api.js';
import { ApiError } from '@/lib/apiClient.js';
import { formatEuroCents } from '@/lib/money.js';

const periodLabel = (period) => (period === 0 ? 'Année' : `Trimestre ${period}`);
const formatDay = (day) =>
  new Date(`${day.slice(0, 10)}T12:00:00Z`).toLocaleDateString('fr-FR', {
    timeZone: 'Europe/Paris',
  });

/** Droits par cavalier, facture groupée et confirmation d'un devis calculé par le serveur.
 * @param {{ riders: Array<any>, familyId?: string }} props
 */
export function RiderContractsPanel({ riders, familyId }) {
  const qc = useQueryClient();
  const id = useId();
  const [selectedSeasonId, setSelectedSeasonId] = useState('');
  const [choices, setChoices] = useState({});
  const [quote, setQuote] = useState(null);
  const [success, setSuccess] = useState('');
  const actionRef = useRef(null);
  const feedbackRef = useRef(null);
  const formRef = useRef(null);
  const seasonsQuery = useQuery({ queryKey: publicSchoolSeasonsKey, queryFn: fetchPublicSeasons });
  const contractsQuery = useQuery({
    queryKey: ['rider-contracts', familyId ?? 'self'],
    queryFn: () => fetchRiderContracts(familyId),
  });
  const seasons = seasonsQuery.data ?? [];
  const season = seasons.find((item) => item.id === selectedSeasonId) ?? seasons[0];
  const contracts = contractsQuery.data ?? [];
  const input = {
    seasonId: season?.id,
    selections: riders.flatMap((rider) =>
      choices[rider.id]?.offerId ? [{ riderId: rider.id, ...choices[rider.id] }] : []
    ),
  };
  const quoteMutation = useMutation({
    mutationFn: (body) => quoteRiderContracts(body, familyId),
    onSuccess: setQuote,
  });
  const createMutation = useMutation({
    mutationFn: (body) => createRiderContracts(body, familyId),
    onSuccess: (result) => {
      setQuote(null);
      setChoices({});
      setSuccess(
        `Engagements enregistrés. Facture ${result.invoice.number} créée pour la famille.`
      );
      for (const queryKey of [
        ['rider-contracts'],
        ['client-invoices'],
        ['admin-invoices'],
        ['admin-members'],
        ['family-subscription'],
        ['admin-seasons'],
      ])
        qc.invalidateQueries({ queryKey });
    },
    onError: (error) => {
      setQuote(null);
      if (error instanceof ApiError && error.status === 409) {
        void qc.invalidateQueries({ queryKey: publicSchoolSeasonsKey });
      }
    },
  });
  const busy = quoteMutation.isPending || createMutation.isPending;
  const error = createMutation.error ?? quoteMutation.error;

  useEffect(() => {
    if (busy || !(quote || error || success)) return;
    const active = document.activeElement;
    if (active === document.body || active === actionRef.current) feedbackRef.current?.focus();
  }, [busy, quote, error, success]);

  const change = (riderId, value) => {
    setChoices((previous) => ({ ...previous, [riderId]: value }));
    setQuote(null);
    setSuccess('');
    quoteMutation.reset();
    createMutation.reset();
  };

  async function retryCatalog(event) {
    const trigger = event.currentTarget;
    const result = await seasonsQuery.refetch();
    const active = document.activeElement;
    if (result.isSuccess && (active === trigger || active === document.body)) {
      const next = feedbackRef.current ?? formRef.current?.querySelector('select');
      next?.focus();
    }
  }
  return (
    <Card title="Engagements des cavaliers">
      <QueryState
        isPending={seasonsQuery.isPending || contractsQuery.isPending}
        isError={seasonsQuery.isLoadingError || contractsQuery.isError}
        error={seasonsQuery.isLoadingError ? seasonsQuery.error : contractsQuery.error}
        onRetry={() => {
          seasonsQuery.refetch();
          contractsQuery.refetch();
        }}
      >
        <div className="space-y-4 font-sans text-sm">
          <p>
            Une formule et des droits aux séances pour chaque cavalier, une facture groupée pour la
            famille. Les séances rendues sont à rattraper avant la fin de la saison, hors vacances
            scolaires.
          </p>
          {seasonsQuery.isRefetchError ? (
            <Alert variant="info">
              <p>
                Le catalogue n’a pas pu être actualisé. Vérifiez les prix et les droits dans le
                prochain récapitulatif.
              </p>
              <Button
                type="button"
                variant="secondary"
                className="mt-2"
                loading={seasonsQuery.isFetching}
                onClick={retryCatalog}
              >
                Actualiser le catalogue
              </Button>
            </Alert>
          ) : null}
          {contracts.length ? (
            <ul className="space-y-3" aria-label="Engagements existants">
              {contracts.map((contract) => (
                <li key={contract.id} className="rounded-lg border border-border-on-card p-3">
                  <p className="font-semibold">
                    {contract.rider.firstName} {contract.rider.lastName} — {contract.planName}
                  </p>
                  <p>
                    {periodLabel(contract.period)} : {formatDay(contract.startsOn)} au{' '}
                    {formatDay(contract.endsOn)}
                  </p>
                  <p>
                    {contract.isExpired
                      ? 'Droits expirés'
                      : `${contract.remainingSessions} séance(s) restante(s) sur ${contract.sessionCount}`}{' '}
                    · fin des rattrapages : {formatDay(contract.expiresOn)}
                  </p>
                  <p>
                    {formatEuroCents(contract.totalCents)} · {contract.paymentCount} paiement(s)
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-on-card">Aucun engagement enregistré.</p>
          )}
          {success ? (
            <Alert ref={feedbackRef} tabIndex={-1} variant="success" className="scroll-mt-24">
              {success}
            </Alert>
          ) : null}
          {!familyId ? <BillingAddressNotice /> : null}
          {riders.length === 0 ? (
            <p>
              Ajoutez un cavalier avant de choisir sa formule.
              {!familyId ? (
                <Link className="ml-2 underline" to="/app/cavaliers">
                  Mes cavaliers
                </Link>
              ) : null}
            </p>
          ) : !season || season.offers.length === 0 ? (
            <p>Le club n’a pas encore publié de formule saisonnière. Contactez le secrétariat.</p>
          ) : (
            <form
              ref={formRef}
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (!busy && input.selections.length) {
                  actionRef.current = event.nativeEvent.submitter ?? document.activeElement;
                  setSuccess('');
                  setQuote(null);
                  createMutation.reset();
                  quoteMutation.mutate(input);
                }
              }}
            >
              <Field label="Saison" htmlFor={`${id}-season`}>
                <Select
                  id={`${id}-season`}
                  value={season.id}
                  disabled={busy}
                  options={seasons.map((item) => ({
                    value: item.id,
                    label: `${item.name} — zone ${item.schoolZone}`,
                  }))}
                  onChange={(event) => {
                    setSelectedSeasonId(event.target.value);
                    setChoices({});
                    setQuote(null);
                    setSuccess('');
                    quoteMutation.reset();
                    createMutation.reset();
                  }}
                />
              </Field>
              {riders.map((rider) => {
                const choice = choices[rider.id];
                const offer = season.offers.find((item) => item.id === choice?.offerId);
                return (
                  <fieldset
                    key={rider.id}
                    disabled={busy}
                    className="space-y-3 rounded-lg border border-border-on-card p-3"
                  >
                    <legend className="px-1 font-semibold">
                      {rider.firstName} {rider.lastName}
                    </legend>
                    <Field label="Formule et engagement" htmlFor={`${id}-${rider.id}-offer`}>
                      <Select
                        id={`${id}-${rider.id}-offer`}
                        value={choice?.offerId ?? ''}
                        options={[
                          { value: '', label: 'Ne pas inscrire maintenant' },
                          ...season.offers.map((item) => ({
                            value: item.id,
                            label: `${item.plan.name} · ${periodLabel(item.period)} · ${item.sessionCount} séances · ${formatEuroCents(item.priceCents)}`,
                          })),
                        ]}
                        onChange={(event) => {
                          const selected = season.offers.find(
                            (item) => item.id === event.target.value
                          );
                          change(rider.id, {
                            offerId: event.target.value,
                            paymentCount: selected?.period === 0 ? 10 : 1,
                          });
                        }}
                      />
                    </Field>
                    {offer?.period === 0 ? (
                      <Field
                        label="Paiement du forfait annuel"
                        htmlFor={`${id}-${rider.id}-payments`}
                      >
                        <Select
                          id={`${id}-${rider.id}-payments`}
                          value={String(choice.paymentCount)}
                          options={[
                            { value: '10', label: '10 échéances' },
                            { value: '3', label: '3 échéances' },
                          ]}
                          onChange={(event) =>
                            change(rider.id, {
                              ...choice,
                              paymentCount: Number(event.target.value),
                            })
                          }
                        />
                      </Field>
                    ) : offer ? (
                      <p>Engagement limité au trimestre choisi, payable en une fois.</p>
                    ) : null}
                  </fieldset>
                );
              })}
              {error ? (
                <Alert ref={feedbackRef} tabIndex={-1} className="scroll-mt-24">
                  {error.message ?? 'Souscription impossible. Réessayez.'}
                </Alert>
              ) : null}
              <Button
                type="submit"
                variant="secondary"
                loading={quoteMutation.isPending}
                disabled={createMutation.isPending || input.selections.length === 0}
              >
                Vérifier le récapitulatif
              </Button>
              {quote ? (
                <section
                  className="space-y-3 rounded-lg border border-border-on-card p-3"
                  aria-labelledby={`${id}-recap`}
                >
                  <h4 ref={feedbackRef} tabIndex={-1} className="scroll-mt-24 font-semibold">
                    <span id={`${id}-recap`} className="block">
                      Récapitulatif de souscription
                    </span>
                    {quote.seasonName} — total famille : {formatEuroCents(quote.totalCents)}
                  </h4>
                  <ul className="space-y-2">
                    {quote.lines.map((line) => (
                      <li key={line.riderId}>
                        {line.riderName} : {line.planName}, {periodLabel(line.period)},{' '}
                        {line.sessionCount} séances, {formatEuroCents(line.totalCents)}
                        {line.discountCents > 0
                          ? ` (réduction ${line.discountLabel} : −${formatEuroCents(line.discountCents)})`
                          : ''}
                        . Engagement du {formatDay(line.startsOn)} au {formatDay(line.endsOn)},
                        rattrapages avant le {formatDay(line.expiresOn)}.
                      </li>
                    ))}
                  </ul>
                  <p className="font-semibold">Échéancier de la facture groupée</p>
                  <ul>
                    {quote.installments.map((item) => (
                      <li key={item.dueOn}>
                        {formatDay(item.dueOn)} : {formatEuroCents(item.amountCents)}
                      </li>
                    ))}
                  </ul>
                  <p>
                    L’engagement annuel reste valable pour toute l’année, quel que soit le nombre de
                    paiements.
                  </p>
                  <Button
                    type="button"
                    loading={createMutation.isPending}
                    disabled={quoteMutation.isPending}
                    onClick={(event) => {
                      actionRef.current = event.currentTarget;
                      createMutation.mutate({
                        seasonId: quote.seasonId,
                        selections: quote.lines.map((line) => ({
                          riderId: line.riderId,
                          offerId: line.offerId,
                          paymentCount: line.paymentCount,
                        })),
                        expectedTotalCents: quote.totalCents,
                        expectedQuoteFingerprint: quote.fingerprint,
                      });
                    }}
                  >
                    Confirmer les engagements
                  </Button>
                </section>
              ) : null}
            </form>
          )}
        </div>
      </QueryState>
    </Card>
  );
}
