import { financialMovementExportQuerySchema } from '@equime/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';

import { Alert } from '@/components/ui/alert.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Card } from '@/components/ui/card.jsx';
import { Field } from '@/components/ui/field.jsx';
import { Input } from '@/components/ui/input.jsx';
import { downloadFinancialMovementsCsv } from '@/features/billing/api.js';

export function FinancialMovementExportCard() {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Paris' });
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [validation, setValidation] = useState('');
  const download = useMutation({
    mutationFn: ({ from, to }) => downloadFinancialMovementsCsv(from, to),
  });
  function change(setter, value) {
    setter(value);
    setValidation('');
    download.reset();
  }
  return (
    <section aria-labelledby="movements-title" className="min-w-0">
      <Card>
        <h2 id="movements-title" className="font-display text-2xl text-primary">
          Encaissements et remboursements
        </h2>
        <p className="my-3 text-sm text-muted-on-card">
          Export par date de mouvement à Marseille, même si la facture a été émise plus tôt. Chaque
          échéance réglée est comptée une seule fois. Les encaissements utilisent leur date
          d’enregistrement ; les remboursements, la date renseignée par le club. Ce fichier ne
          remplace pas le relevé bancaire ni les factures et avoirs.
        </p>
        <form
          className="grid gap-3 sm:flex sm:flex-wrap sm:items-end"
          onSubmit={(event) => {
            event.preventDefault();
            const parsed = financialMovementExportQuerySchema.safeParse({ from, to });
            if (!parsed.success) {
              setValidation(parsed.error.issues[0].message);
              return;
            }
            setValidation('');
            download.mutate(parsed.data);
          }}
        >
          <Field label="Début de période" htmlFor="movements-from">
            <Input
              id="movements-from"
              type="date"
              required
              value={from}
              disabled={download.isPending}
              onChange={(event) => change(setFrom, event.target.value)}
            />
          </Field>
          <Field label="Fin de période" htmlFor="movements-to">
            <Input
              id="movements-to"
              type="date"
              required
              value={to}
              disabled={download.isPending}
              onChange={(event) => change(setTo, event.target.value)}
            />
          </Field>
          <Button type="submit" variant="secondary" loading={download.isPending}>
            Télécharger les mouvements
          </Button>
        </form>
        <p className="mt-2 text-sm text-muted-on-card">
          Période limitée à 366 jours et 10 000 mouvements. Un export trop volumineux est refusé
          sans retirer de lignes.
        </p>
        {validation || download.isError ? (
          <Alert className="mt-3">{validation || download.error.message}</Alert>
        ) : null}
        {download.isSuccess ? (
          <p role="status" className="mt-3 text-sm">
            Téléchargement des mouvements demandé pour la période du {from} au {to}.
          </p>
        ) : null}
      </Card>
    </section>
  );
}
