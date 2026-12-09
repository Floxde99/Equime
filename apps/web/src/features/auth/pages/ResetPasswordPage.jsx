import { PASSWORD_POLICY, resetPasswordFormSchema } from '@equime/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router';

import { resetPassword } from '../api.js';

import { Alert } from '@/components/ui/alert.jsx';
import { Button } from '@/components/ui/button.jsx';
import { Field } from '@/components/ui/field.jsx';
import { Input } from '@/components/ui/input.jsx';

const validateReset = zodResolver(resetPasswordFormSchema);

/** Les liens déjà envoyés avec `?token=` restent valides jusqu'à leur expiration. */
export function ResetPasswordPage() {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const token =
    new URLSearchParams(hash.slice(1)).get('token') ??
    new URLSearchParams(search).get('token') ??
    '';
  const [done, setDone] = useState(false);
  const [serverError, setServerError] = useState(null);
  const confirmationRef = useRef(null);

  useEffect(() => {
    if (done && document.activeElement === document.body) confirmationRef.current?.focus();
  }, [done]);

  const {
    register: field,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: (values, context, options) => validateReset({ ...values, token }, context, options),
  });

  async function onSubmit(values) {
    setServerError(null);
    try {
      await resetPassword({ token: values.token, password: values.password });
      setDone(true);
      navigate({ pathname }, { replace: true });
    } catch (err) {
      setServerError(err.message);
    }
  }

  return (
    <>
      <h1 className="font-display text-4xl text-on-card">Nouveau mot de passe</h1>

      {done ? (
        <>
          <Alert ref={confirmationRef} variant="success" className="mt-6" tabIndex={-1}>
            Mot de passe mis à jour. Vous pouvez vous connecter.
          </Alert>
          <p className="mt-6 text-center font-sans text-sm">
            <Link to="/login" className="text-text underline underline-offset-2 hover:text-primary">
              Se connecter
            </Link>
          </p>
        </>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-6 space-y-4">
          {serverError && <Alert>{serverError}</Alert>}
          {!token && (
            <Alert>
              Lien invalide : ouvrez le lien reçu par email, ou refaites une demande depuis
              «&nbsp;Mot de passe oublié&nbsp;».
            </Alert>
          )}

          <Field
            label="Nouveau mot de passe"
            htmlFor="password"
            error={errors.password?.message}
            hint={PASSWORD_POLICY}
          >
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              invalid={!!errors.password}
              {...field('password')}
            />
          </Field>

          <Field
            label="Confirmer le nouveau mot de passe"
            htmlFor="confirm-password"
            error={errors.confirmPassword?.message}
          >
            <Input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              invalid={!!errors.confirmPassword}
              {...field('confirmPassword')}
            />
          </Field>

          <Button type="submit" loading={isSubmitting} disabled={!token} className="w-full">
            Mettre à jour
          </Button>
          <p className="text-center font-sans text-sm">
            <Link to="/mot-de-passe-oublie" className="underline underline-offset-2">
              Demander un nouveau lien
            </Link>
          </p>
        </form>
      )}
    </>
  );
}
