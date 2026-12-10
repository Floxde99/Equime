import {
  MARSEILLE_CALENDAR_PRESETS,
  schoolSeasonBodySchema,
  seasonOfferBodySchema,
  tenMonthlyPaymentDays,
} from '@equime/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useIsMutating, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';

import { Alert } from '@/components/ui/alert.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Card } from '@/components/ui/card.jsx';
import { Field } from '@/components/ui/field.jsx';
import { Input } from '@/components/ui/input.jsx';
import { QueryState } from '@/components/ui/query-state.jsx';
import { Select } from '@/components/ui/select.jsx';
import {
  createSchoolSeason,
  fetchAdminSeasons,
  fetchSubscriptionPlans,
  publicSchoolSeasonsKey,
  publishSchoolSeason,
  saveSeasonOffer,
  updateSchoolSeason,
  unpublishSchoolSeason,
} from '@/features/billing/api.js';
import { formatEuroCents, parseEuroInput } from '@/lib/money.js';

const resolveOffer = zodResolver(seasonOfferBodySchema);

const periodName = (period) => (period === 0 ? 'Engagement annuel' : `Trimestre ${period}`);

/** Configuration du club avant ouverture des contrats individuels. */
export function AdminSeasonPanel() {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState('');
  const seasons = useQuery({ queryKey: ['admin-school-seasons'], queryFn: fetchAdminSeasons });
  const plans = useQuery({ queryKey: ['subscription-plans'], queryFn: fetchSubscriptionPlans });
  const busy = useIsMutating({ mutationKey: ['season-editor'] }) > 0;
  const selected = seasons.data?.find((season) => season.id === selectedId);

  const saved = (season) => {
    qc.setQueryData(['admin-school-seasons'], (current = []) => [
      season,
      ...current.filter((item) => item.id !== season.id),
    ]);
    setSelectedId(season.id);
    qc.invalidateQueries({ queryKey: ['admin-school-seasons'] });
    qc.invalidateQueries({ queryKey: publicSchoolSeasonsKey });
  };

  return (
    <section className="space-y-4" aria-labelledby="seasons-title">
      <h2 id="seasons-title" className="font-serif text-xl text-text">
        Calendrier et tarifs saisonniers
      </h2>
      <QueryState
        isPending={seasons.isPending || plans.isPending}
        isError={seasons.isError || plans.isError}
        error={seasons.error ?? plans.error}
        onRetry={() => {
          seasons.refetch();
          plans.refetch();
        }}
      >
        <Select
          label="Saison à configurer"
          id="selected-season"
          value={selectedId}
          disabled={busy}
          onChange={(event) => setSelectedId(event.target.value)}
          options={[
            { value: '', label: 'Créer une saison' },
            ...(seasons.data ?? []).map((season) => ({
              value: season.id,
              label: `${season.name} — ${season.publishedAt ? 'publiée' : 'brouillon'}`,
            })),
          ]}
        />
        <SeasonEditor
          key={selectedId || 'new'}
          season={selected}
          plans={plans.data ?? []}
          onSaved={saved}
        />
      </QueryState>
    </section>
  );
}

/** @param {any} season */
function calendarDefaults(season) {
  return {
    name: season?.name ?? '',
    schoolZone: season?.schoolZone ?? 'B',
    startOn: season?.startOn ?? '',
    endOn: season?.endOn ?? '',
    firstTermEndsOn: season?.terms[0]?.endOn ?? '',
    secondTermEndsOn: season?.terms[1]?.endOn ?? '',
    closures:
      season?.closures.map(({ label, startOn, resumeOn }) => ({ label, startOn, resumeOn })) ?? [],
    paymentSchedules:
      season?.paymentSchedules.map(({ installments, dueDays }) => ({ installments, dueDays })) ??
      [],
  };
}

/** @param {{ season?: any, plans: any[], onSaved: (season: any) => void }} props */
function SeasonEditor({ season, plans, onSaved }) {
  const qc = useQueryClient();
  const [confirmed, setConfirmed] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [firstDueOn, setFirstDueOn] = useState('');
  const form = useForm({
    resolver: zodResolver(schoolSeasonBodySchema),
    defaultValues: calendarDefaults(season),
  });
  const closures = useFieldArray({ control: form.control, name: 'closures' });
  const schedules = useFieldArray({ control: form.control, name: 'paymentSchedules' });
  const offerForm = useForm({
    resolver: (values, context, options) =>
      resolveOffer({ ...values, priceCents: parseEuroInput(values.priceCents) }, context, options),
    defaultValues: {
      planId: plans.find((plan) => plan.active)?.id ?? '',
      period: 0,
      priceCents: '',
      sessionCount: '',
    },
  });
  const calendarMutation = useMutation({
    mutationKey: ['season-editor'],
    mutationFn: (values) =>
      season ? updateSchoolSeason(season.id, values) : createSchoolSeason(values),
    onSuccess: (updated) => {
      form.reset(calendarDefaults(updated));
      onSaved(updated);
      setFeedback('Calendrier enregistré.');
      setConfirmed(false);
    },
  });
  const offerMutation = useMutation({
    mutationKey: ['season-editor'],
    mutationFn: (values) => saveSeasonOffer(season.id, values),
    onSuccess: (offer) => {
      offerForm.reset({
        planId: offer.planId,
        period: offer.period,
        priceCents: (offer.priceCents / 100).toFixed(2),
        sessionCount: offer.sessionCount,
      });
      qc.invalidateQueries({ queryKey: ['admin-school-seasons'] });
      setFeedback('Tarif enregistré.');
      setConfirmed(false);
    },
  });
  const publishMutation = useMutation({
    mutationKey: ['season-editor'],
    mutationFn: () => publishSchoolSeason(season.id),
    onSuccess: (updated) => {
      onSaved(updated);
      setFeedback('Saison publiée. Son calendrier et ses tarifs sont figés.');
    },
  });
  const unpublishMutation = useMutation({
    mutationKey: ['season-editor'],
    mutationFn: () => unpublishSchoolSeason(season.id),
    onSuccess: (updated) => {
      form.reset(calendarDefaults(updated));
      onSaved(updated);
      setConfirmed(false);
      setFeedback('La saison est de nouveau en brouillon.');
    },
  });
  const busy =
    calendarMutation.isPending ||
    offerMutation.isPending ||
    publishMutation.isPending ||
    unpublishMutation.isPending;
  const published = Boolean(season?.publishedAt);
  const schoolYear = Number(form.watch('startOn').slice(0, 4));
  const calendarPreset =
    form.watch('schoolZone') === 'B' ? MARSEILLE_CALENDAR_PRESETS[schoolYear] : undefined;
  const dirty = form.formState.isDirty || offerForm.formState.isDirty;
  const dateFields = [
    ['startOn', 'Premier jour de la saison'],
    ['endOn', 'Dernier jour de la saison'],
    ['firstTermEndsOn', 'Dernier jour du trimestre 1'],
    ['secondTermEndsOn', 'Dernier jour du trimestre 2'],
  ];

  if (published)
    return (
      <Card title={season.name}>
        <p className="font-sans text-sm text-on-card">
          Zone {season.schoolZone} · du {season.startOn} au {season.endOn}. Calendrier et tarifs
          publiés.
        </p>
        {season.terms.map((term) => (
          <p key={term.id} className="font-sans text-sm text-muted-on-card">
            Trimestre {term.position} : du {term.startOn} au {term.endOn}
          </p>
        ))}
        <ul className="mt-3 space-y-2 font-sans text-sm text-on-card">
          {season.closures.map((closure) => (
            <li key={closure.id}>
              {closure.label} : fermé dès le {closure.startOn}, reprise le {closure.resumeOn}
            </li>
          ))}
        </ul>
        <OfferList offers={season.offers} />
        {season.paymentSchedules.map((schedule) => (
          <p key={schedule.id} className="mt-3 font-sans text-sm text-on-card">
            Paiement en {schedule.installments} fois : {schedule.dueDays.join(' · ')}
          </p>
        ))}
        <p className="mt-3 font-sans text-sm text-muted-on-card">
          Pour corriger la configuration avant ouverture des inscriptions, repassez cette saison en
          brouillon. Elle sera retirée du catalogue public jusqu’à sa nouvelle publication.
        </p>
        {unpublishMutation.isError ? <Alert>{unpublishMutation.error.message}</Alert> : null}
        <Button
          type="button"
          variant="secondary"
          className="mt-3"
          loading={unpublishMutation.isPending}
          disabled={busy}
          onClick={() => unpublishMutation.mutate()}
        >
          Reprendre la configuration
        </Button>
        {feedback ? (
          <p role="status" className="mt-3 font-sans text-sm text-on-card">
            {feedback}
          </p>
        ) : null}
      </Card>
    );

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Calendrier du club">
        <form
          className="space-y-4"
          noValidate
          onSubmit={form.handleSubmit((values) => {
            setFeedback('');
            calendarMutation.mutate(values);
          })}
        >
          <fieldset disabled={busy} className="min-w-0 space-y-4">
            <Field
              label="Nom de la saison"
              htmlFor="season-name"
              error={form.formState.errors.name?.message}
            >
              <Input {...form.register('name')} />
            </Field>
            <Field
              label="Zone scolaire"
              htmlFor="season-zone"
              error={form.formState.errors.schoolZone?.message}
            >
              <Select
                options={['A', 'B', 'C'].map((value) => ({
                  value,
                  label: `Zone ${value}${value === 'B' ? ' — Marseille' : ''}`,
                }))}
                {...form.register('schoolZone')}
              />
            </Field>
            <p className="font-sans text-sm text-muted-on-card">
              Saison de septembre à juin. Les trois trimestres suivent les dates fixées par le club
              ; le troisième finit avec la saison.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {dateFields.map(([name, label]) => (
                <Field
                  key={name}
                  label={label}
                  htmlFor={`season-${name}`}
                  error={form.formState.errors[name]?.message}
                >
                  <Input type="date" {...form.register(name)} />
                </Field>
              ))}
            </div>
            <h3 className="font-sans text-sm font-semibold text-on-card">Vacances et fermetures</h3>
            <p className="font-sans text-sm text-muted-on-card">
              Le premier jour est fermé. Le jour de reprise est ouvert. Ajoutez les vacances
              scolaires et les fermetures propres au club.
            </p>
            {calendarPreset ? (
              <Button
                type="button"
                variant="secondary"
                disabled={closures.fields.length > 0}
                onClick={() => {
                  closures.replace(calendarPreset.closures.map((closure) => ({ ...closure })));
                  setConfirmed(false);
                }}
              >
                Préremplir les vacances {schoolYear}–{schoolYear + 1}, zone B
              </Button>
            ) : null}
            {calendarPreset ? (
              <p className="font-sans text-xs text-muted-on-card">
                Préremplissage disponible pour une liste vide. Dates issues de{' '}
                <a
                  className="underline"
                  href={calendarPreset.source}
                  target="_blank"
                  rel="noreferrer"
                >
                  la source officielle
                </a>
                , à adapter aux fermetures du club. Le calendrier scolaire fait débuter les vacances
                après les cours du premier jour indiqué.
              </p>
            ) : null}
            {closures.fields.map((closure, index) => (
              <div
                key={closure.id}
                className="space-y-3 rounded-lg border border-border-on-card p-3"
              >
                <Field
                  label={`Fermeture ${index + 1}`}
                  htmlFor={`closure-${index}-label`}
                  error={form.formState.errors.closures?.[index]?.label?.message}
                >
                  <Input {...form.register(`closures.${index}.label`)} />
                </Field>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field
                    label={`Début de fermeture ${index + 1}`}
                    htmlFor={`closure-${index}-start`}
                    error={form.formState.errors.closures?.[index]?.startOn?.message}
                  >
                    <Input type="date" {...form.register(`closures.${index}.startOn`)} />
                  </Field>
                  <Field
                    label={`Reprise ${index + 1}`}
                    htmlFor={`closure-${index}-resume`}
                    error={form.formState.errors.closures?.[index]?.resumeOn?.message}
                  >
                    <Input type="date" {...form.register(`closures.${index}.resumeOn`)} />
                  </Field>
                </div>
                <Button type="button" variant="secondary" onClick={() => closures.remove(index)}>
                  Supprimer la fermeture {index + 1}
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="secondary"
              onClick={() => closures.append({ label: '', startOn: '', resumeOn: '' })}
            >
              Ajouter une fermeture
            </Button>
            <h3 className="font-sans text-sm font-semibold text-on-card">Dates de paiement</h3>
            <p className="font-sans text-sm text-muted-on-card">
              Ces échéances règlent le forfait. Elles ne créent pas de nouvelles séances. Les trois
              dates servent aux paiements trimestriels ; les dix dates servent à l’échelonnement
              annuel.
            </p>
            {!schedules.fields.some((schedule) => schedule.installments === 3) ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => schedules.append({ installments: 3, dueDays: ['', '', ''] })}
              >
                Ajouter les trois dates trimestrielles
              </Button>
            ) : null}
            {!schedules.fields.some((schedule) => schedule.installments === 10) ? (
              <div className="space-y-3">
                <Field
                  label="Première échéance pour le paiement en dix fois"
                  htmlFor="first-payment-date"
                >
                  <Input
                    type="date"
                    value={firstDueOn}
                    onChange={(event) => setFirstDueOn(event.target.value)}
                  />
                </Field>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={tenMonthlyPaymentDays(firstDueOn).length !== 10}
                  onClick={() =>
                    schedules.append({
                      installments: 10,
                      dueDays: tenMonthlyPaymentDays(firstDueOn),
                    })
                  }
                >
                  Préparer les dix dates mensuelles
                </Button>
              </div>
            ) : null}
            {schedules.fields.map((schedule, scheduleIndex) => (
              <div
                key={schedule.id}
                className="space-y-3 rounded-lg border border-border-on-card p-3"
              >
                <h4 className="font-sans text-sm font-semibold text-on-card">
                  Paiement en {schedule.installments} fois
                </h4>
                <div className="grid gap-3 sm:grid-cols-2">
                  {schedule.dueDays.map((_day, dateIndex) => (
                    <Field
                      key={dateIndex}
                      label={`Échéance ${dateIndex + 1} du paiement en ${schedule.installments} fois`}
                      htmlFor={`schedule-${scheduleIndex}-${dateIndex}`}
                      error={
                        form.formState.errors.paymentSchedules?.[scheduleIndex]?.dueDays?.[
                          dateIndex
                        ]?.message
                      }
                    >
                      <Input
                        type="date"
                        {...form.register(`paymentSchedules.${scheduleIndex}.dueDays.${dateIndex}`)}
                      />
                    </Field>
                  ))}
                </div>
                {form.formState.errors.paymentSchedules?.[scheduleIndex]?.dueDays?.message ? (
                  <Alert>
                    {form.formState.errors.paymentSchedules[scheduleIndex].dueDays.message}
                  </Alert>
                ) : null}
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => schedules.remove(scheduleIndex)}
                >
                  Retirer le paiement en {schedule.installments} fois
                </Button>
              </div>
            ))}
            {calendarMutation.isError ? <Alert>{calendarMutation.error.message}</Alert> : null}
            <Button type="submit" loading={calendarMutation.isPending}>
              Enregistrer le calendrier
            </Button>
          </fieldset>
        </form>
      </Card>

      <Card title="Tarifs et droits par cavalier">
        {!season ? (
          <p className="font-sans text-sm text-muted-on-card">
            Enregistrez le calendrier pour renseigner les tarifs annuels et trimestriels.
          </p>
        ) : (
          <div className="space-y-4">
            <p className="font-sans text-sm text-muted-on-card">
              Renseignez le prix total de l’engagement et le nombre exact de séances prévu, hors
              vacances. L’échelonnement du paiement sera distinct de ces droits.
            </p>
            <OfferList offers={season.offers} />
            <form
              className="space-y-4"
              noValidate
              onSubmit={offerForm.handleSubmit((values) => {
                setFeedback('');
                offerMutation.mutate(values);
              })}
            >
              <fieldset disabled={busy} className="min-w-0 space-y-4">
                <Field
                  label="Formule du cavalier"
                  htmlFor="offer-plan"
                  error={offerForm.formState.errors.planId?.message}
                >
                  <Select
                    options={[
                      { value: '', label: 'Choisir une formule' },
                      ...plans
                        .filter((plan) => plan.active)
                        .map((plan) => ({ value: plan.id, label: plan.name })),
                    ]}
                    {...offerForm.register('planId')}
                  />
                </Field>
                <Field
                  label="Durée d’engagement"
                  htmlFor="offer-period"
                  error={offerForm.formState.errors.period?.message}
                >
                  <Select
                    options={[0, 1, 2, 3].map((period) => ({
                      value: String(period),
                      label: periodName(period),
                    }))}
                    {...offerForm.register('period')}
                  />
                </Field>
                <Field
                  label="Prix total par cavalier (€)"
                  htmlFor="offer-price"
                  error={offerForm.formState.errors.priceCents?.message}
                >
                  <Input
                    id="offer-price"
                    inputMode="decimal"
                    {...offerForm.register('priceCents')}
                  />
                </Field>
                <Field
                  label="Séances prévues pour cet engagement"
                  htmlFor="offer-sessions"
                  error={offerForm.formState.errors.sessionCount?.message}
                >
                  <Input
                    type="number"
                    min="1"
                    max="2000"
                    step="1"
                    {...offerForm.register('sessionCount')}
                  />
                </Field>
                {offerMutation.isError ? <Alert>{offerMutation.error.message}</Alert> : null}
                <Button type="submit" loading={offerMutation.isPending}>
                  Enregistrer le tarif
                </Button>
              </fieldset>
            </form>
            <div className="space-y-3 border-t border-border-on-card pt-4">
              <label className="flex items-start gap-3 font-sans text-sm text-on-card">
                <input
                  type="checkbox"
                  className="mt-1 h-5 w-5 shrink-0 accent-primary"
                  checked={confirmed}
                  disabled={busy || dirty}
                  onChange={(event) => setConfirmed(event.target.checked)}
                />
                J’ai vérifié les trois trimestres, les vacances, les fermetures, les échéances et
                les tarifs enregistrés.
              </label>
              <p className="font-sans text-xs text-muted-on-card">
                La publication fige ces informations. Enregistrez vos modifications avant de
                publier.
              </p>
              {publishMutation.isError ? <Alert>{publishMutation.error.message}</Alert> : null}
              <Button
                type="button"
                disabled={busy || dirty || !confirmed || !season.offers.length}
                loading={publishMutation.isPending}
                onClick={() => {
                  setFeedback('');
                  publishMutation.mutate();
                }}
              >
                Publier la saison
              </Button>
            </div>
          </div>
        )}
        {feedback ? (
          <p role="status" className="mt-3 font-sans text-sm text-on-card">
            {feedback}
          </p>
        ) : null}
      </Card>
    </div>
  );
}

/** @param {{ offers: any[] }} props */
function OfferList({ offers }) {
  if (!offers.length)
    return (
      <p className="font-sans text-sm text-muted-on-card">Aucun tarif saisonnier enregistré.</p>
    );
  return (
    <ul className="space-y-2 font-sans text-sm text-on-card">
      {offers.map((offer) => (
        <li key={offer.id} className="rounded-lg border border-border-on-card p-3 wrap-anywhere">
          {offer.plan.name} · {periodName(offer.period)} : {formatEuroCents(offer.priceCents)} par
          cavalier, {offer.sessionCount} séance(s)
        </li>
      ))}
    </ul>
  );
}
