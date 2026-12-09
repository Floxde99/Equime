import {
  AFFINITY_TYPE_LABELS,
  DOCUMENT_STATUS_LABELS,
  RIDER_LEVEL_LABELS,
  RIDER_LEVEL_VALUES,
  createRiderSchema,
} from '@equime/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import { Alert } from '@/components/ui/alert.jsx';
import { Badge } from '@/components/ui/badge.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Card } from '@/components/ui/card.jsx';
import { ConfirmDialog } from '@/components/ui/dialog.jsx';
import { EmptyState } from '@/components/ui/empty-state.jsx';
import { Field } from '@/components/ui/field.jsx';
import { HorsePortrait } from '@/components/ui/horse-portrait.jsx';
import { Input } from '@/components/ui/input.jsx';
import { PageHeader } from '@/components/ui/page-header.jsx';
import { QueryState } from '@/components/ui/query-state.jsx';
import { Select } from '@/components/ui/select.jsx';
import {
  createRider,
  declareMedicalCertificate,
  deleteRider,
  fetchHorses,
  fetchLicenseDocument,
  fetchRiderAffinities,
  fetchRiders,
  updateRider,
  uploadLicense,
  upsertRiderAffinity,
} from '@/features/riders/api.js';
import { isMinor } from '@/lib/riderAge.js';
import { useDocumentViewer } from '@/lib/useDocumentViewer.js';

const DOC_VARIANT = {
  missing: 'danger',
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
};

/** @param {string} status */
function docBadge(status) {
  return <Badge variant={DOC_VARIANT[status] ?? 'default'}>{DOCUMENT_STATUS_LABELS[status]}</Badge>;
}

/** CRUD cavaliers famille + documents + affinités (US-2.1 → 2.3). */
export function RidersPage() {
  const qc = useQueryClient();
  const [editingId, setEditingId] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [feedback, setFeedback] = useState('');

  const {
    data: riders = [],
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['riders'],
    queryFn: fetchRiders,
  });

  const { data: horses = [] } = useQuery({ queryKey: ['horses'], queryFn: fetchHorses });

  const form = useForm({
    resolver: zodResolver(createRiderSchema),
    defaultValues: {
      firstName: '',
      lastName: '',
      birthdate: '',
      level: 'initiation',
      licenseNumber: '',
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (values) => {
      if (editingId) return updateRider(editingId, values);
      return createRider(values);
    },
    onSuccess: () => {
      for (const key of ['riders', 'enrollable', 'my-enrollments', 'planning-attention'])
        qc.invalidateQueries({ queryKey: [key] });
      setFeedback(
        editingId
          ? 'Profil enregistré. Les réservations existantes sont conservées ; le club dispose d’un suivi de leur compatibilité avec le niveau renseigné.'
          : 'Cavalier ajouté.'
      );
      form.reset();
      setEditingId(null);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteRider,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['riders'] }),
  });

  if (isPending || isError) {
    return (
      <QueryState isPending={isPending} isError={isError} error={error} onRetry={refetch}>
        {null}
      </QueryState>
    );
  }

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Espace famille"
        title="Profils & affinités"
        description="Cavaliers de la famille, documents et chevaux préférés."
      />

      {feedback ? (
        <p role="status" className="text-sm">
          {feedback}
        </p>
      ) : null}

      {riders.length === 0 ? (
        <Card>
          <EmptyState title="Aucun cavalier enregistré. Ajoutez votre premier cavalier pour commencer." />
        </Card>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {riders.map((rider) => (
            <RiderCard
              key={rider.id}
              rider={rider}
              horses={horses}
              onEdit={() => {
                setFeedback('');
                setEditingId(rider.id);
                form.reset({
                  firstName: rider.firstName,
                  lastName: rider.lastName,
                  birthdate: rider.birthdate?.slice(0, 10) ?? '',
                  level: rider.level,
                  licenseNumber: rider.licenseNumber ?? '',
                });
              }}
              onDelete={() => setPendingDelete(rider)}
            />
          ))}
        </ul>
      )}

      <Card title={editingId ? 'Modifier le cavalier' : 'Ajouter un cavalier'}>
        <form
          className="space-y-4"
          onSubmit={form.handleSubmit((values) => saveMutation.mutate(values))}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Prénom"
              htmlFor="firstName"
              error={form.formState.errors.firstName?.message}
            >
              <Input id="firstName" {...form.register('firstName')} />
            </Field>
            <Field label="Nom" htmlFor="lastName" error={form.formState.errors.lastName?.message}>
              <Input id="lastName" {...form.register('lastName')} />
            </Field>
          </div>
          <Field
            label="Date de naissance"
            htmlFor="birthdate"
            error={form.formState.errors.birthdate?.message}
          >
            <Input id="birthdate" type="date" {...form.register('birthdate')} />
          </Field>
          <Select
            label="Niveau"
            options={RIDER_LEVEL_VALUES.map((v) => ({ value: v, label: RIDER_LEVEL_LABELS[v] }))}
            {...form.register('level')}
          />
          <Field
            label="Numéro de licence FFE (facultatif)"
            htmlFor="licenseNumber"
            error={form.formState.errors.licenseNumber?.message}
          >
            <Input id="licenseNumber" {...form.register('licenseNumber')} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" disabled={saveMutation.isPending}>
              <Plus className="size-4" aria-hidden="true" />
              {editingId ? 'Enregistrer' : 'Ajouter'}
            </Button>
            {editingId ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setEditingId(null);
                  form.reset();
                }}
              >
                Annuler
              </Button>
            ) : null}
          </div>
        </form>
      </Card>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={
          pendingDelete ? `Supprimer ${pendingDelete.firstName} ${pendingDelete.lastName} ?` : ''
        }
        confirmLabel="Supprimer"
        loading={deleteMutation.isPending}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => {
          deleteMutation.mutate(pendingDelete.id, {
            onSettled: () => setPendingDelete(null),
          });
        }}
      />
    </div>
  );
}

/** @param {{ rider: object, horses: object[], onEdit: () => void, onDelete: () => void }} props */
function RiderCard({ rider, horses, onEdit, onDelete }) {
  const qc = useQueryClient();
  const [medicalAttestation, setMedicalAttestation] = useState(false);
  const [medicalExpiresAt, setMedicalExpiresAt] = useState('');
  const [licenseExpiresAt, setLicenseExpiresAt] = useState('');
  const { open: openDocViewer, openingKey: openingDoc, error: docError } = useDocumentViewer();
  const minor = isMinor(rider.birthdate);

  const { data: affinities = [] } = useQuery({
    queryKey: ['affinities', rider.id],
    queryFn: () => fetchRiderAffinities(rider.id),
  });

  const uploadMutation = useMutation({
    mutationFn: ({ file }) => uploadLicense(rider.id, file, licenseExpiresAt),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['riders'] }),
  });

  const declareMutation = useMutation({
    mutationFn: () => declareMedicalCertificate(rider.id, medicalExpiresAt),
    onSuccess: () => {
      setMedicalAttestation(false);
      qc.invalidateQueries({ queryKey: ['riders'] });
    },
  });

  const affinityMutation = useMutation({
    mutationFn: ({ horseId, affinity }) => upsertRiderAffinity(rider.id, horseId, affinity),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['affinities', rider.id] }),
  });

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-xl text-on-card">
            {rider.firstName} {rider.lastName}
          </h3>
          <p className="font-sans text-sm text-muted">{RIDER_LEVEL_LABELS[rider.level]}</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onEdit}>
            Modifier
          </Button>
          <Button type="button" variant="ghost" onClick={onDelete} aria-label="Supprimer">
            <Trash2 className="size-4 text-danger" />
          </Button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <span className="font-sans text-xs text-muted">
          {minor === null
            ? 'Document de santé :'
            : minor
              ? 'Questionnaire de santé :'
              : 'Certificat médical :'}
        </span>{' '}
        {docBadge(rider.medicalCertificateStatus)}
        {rider.medicalCertificateExpiresAt ? (
          <span className="font-sans text-xs text-muted">
            (valide jusqu’au{' '}
            {new Date(rider.medicalCertificateExpiresAt).toLocaleDateString('fr-FR', {
              timeZone: 'UTC',
            })}
            )
          </span>
        ) : null}
        {rider.medicalCertificateStatus === 'rejected' &&
        rider.medicalCertificateRejectionReason ? (
          <span className="font-sans text-xs text-danger">
            ({rider.medicalCertificateRejectionReason})
          </span>
        ) : null}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="font-sans text-xs text-muted">Licence :</span>{' '}
        {docBadge(rider.licenseStatus)}
        {rider.licenseNumber ? (
          <span className="font-sans text-xs text-muted">n° {rider.licenseNumber}</span>
        ) : null}
        {rider.licenseExpiresAt ? (
          <span className="font-sans text-xs text-muted">
            (valide jusqu’au{' '}
            {new Date(rider.licenseExpiresAt).toLocaleDateString('fr-FR', { timeZone: 'UTC' })})
          </span>
        ) : null}
        {rider.licenseStatus === 'rejected' && rider.licenseRejectionReason ? (
          <span className="font-sans text-xs text-danger">({rider.licenseRejectionReason})</span>
        ) : null}
        {rider.licenseStatus !== 'missing' ? (
          <Button
            type="button"
            variant="ghost"
            loading={openingDoc === 'license'}
            onClick={() => openDocViewer('license', () => fetchLicenseDocument(rider.id))}
          >
            Voir
          </Button>
        ) : null}
      </div>
      {docError ? <Alert className="mt-2">{docError}</Alert> : null}

      <div className="mt-4 space-y-3 border-t border-border pt-4">
        {minor === null ? (
          <Alert>
            La date de naissance est inconnue. Renseignez-la avant une déclaration de santé.
          </Alert>
        ) : null}
        <p className="font-sans text-sm font-medium text-muted">
          {minor === null
            ? 'Document de santé'
            : minor
              ? 'Questionnaire de santé'
              : 'Certificat médical'}
        </p>
        <p className="font-sans text-xs text-muted-on-card">
          {minor === null
            ? 'Le document requis dépend de la date de naissance.'
            : minor
              ? 'Remplissez le questionnaire de santé du mineur. Si une réponse est « oui », un certificat médical est nécessaire.'
              : 'Certificat médical de non contre-indication à la pratique de l’équitation.'}{' '}
          Aucun document médical n’est envoyé en ligne : présentez l’original au club, qui valide
          après vérification.
        </p>
        <label className="flex items-start gap-2 font-sans text-sm text-on-card">
          <input
            type="checkbox"
            className="mt-1"
            checked={medicalAttestation}
            disabled={minor === null}
            onChange={(e) => setMedicalAttestation(e.target.checked)}
          />
          {minor === null
            ? 'Renseignez la date de naissance pour connaître l’attestation requise.'
            : minor
              ? 'J’atteste sur l’honneur avoir rempli le questionnaire de santé et répondu « non » à toutes les questions.'
              : 'J’atteste sur l’honneur disposer d’un certificat médical valide.'}
        </label>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Valable jusqu’au" htmlFor={`medical-exp-${rider.id}`}>
            <Input
              id={`medical-exp-${rider.id}`}
              type="date"
              value={medicalExpiresAt}
              onChange={(e) => setMedicalExpiresAt(e.target.value)}
            />
          </Field>
          <Button
            type="button"
            variant="secondary"
            disabled={minor === null || !medicalAttestation || !medicalExpiresAt}
            loading={declareMutation.isPending}
            onClick={() => declareMutation.mutate()}
          >
            Déclarer
          </Button>
        </div>
        {declareMutation.isError ? (
          <Alert>{declareMutation.error?.message ?? 'Déclaration impossible'}</Alert>
        ) : null}
      </div>

      <div className="mt-4 space-y-3 border-t border-border pt-4">
        <p className="font-sans text-sm font-medium text-muted">Licence FFE</p>
        <div className="flex flex-wrap items-end gap-2">
          <Field label="Expiration de la licence" htmlFor={`license-exp-${rider.id}`}>
            <Input
              id={`license-exp-${rider.id}`}
              type="date"
              value={licenseExpiresAt}
              onChange={(e) => setLicenseExpiresAt(e.target.value)}
            />
          </Field>
          <label
            className={`inline-flex h-11 items-center rounded-lg border border-border-on-card px-4 font-sans text-sm ${
              !licenseExpiresAt
                ? 'cursor-not-allowed opacity-50'
                : 'cursor-pointer text-muted-on-card hover:bg-border-on-card/40'
            }`}
          >
            <input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              className="sr-only"
              disabled={!licenseExpiresAt}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) uploadMutation.mutate({ file });
              }}
            />
            Téléverser la licence
          </label>
        </div>
        {uploadMutation.isError ? (
          <Alert>{uploadMutation.error?.message ?? 'Téléversement impossible'}</Alert>
        ) : null}
      </div>

      {horses.length > 0 ? (
        <div className="mt-4 space-y-2 border-t border-border pt-4">
          <p className="font-sans text-sm font-medium text-muted">Affinités chevaux</p>
          {horses.map((horse) => {
            const current = affinities.find((a) => a.horseId === horse.id)?.affinity ?? 'neutral';
            return (
              <div key={horse.id} className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-sans text-sm text-text">
                  <HorsePortrait horse={horse} alt="" className="size-8 rounded-full" />
                  {horse.name}
                </span>
                <Select
                  aria-label={`Affinité pour ${horse.name}`}
                  value={current}
                  onChange={(e) =>
                    affinityMutation.mutate({ horseId: horse.id, affinity: e.target.value })
                  }
                  options={Object.entries(AFFINITY_TYPE_LABELS).map(([value, label]) => ({
                    value,
                    label,
                  }))}
                />
              </div>
            );
          })}
        </div>
      ) : null}
    </Card>
  );
}
