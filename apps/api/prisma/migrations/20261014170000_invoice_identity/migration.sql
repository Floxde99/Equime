ALTER TABLE "invoices" ADD COLUMN "billingIdentity" JSONB;

CREATE FUNCTION protect_invoice_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."issuedAt" IS NOT NULL AND NEW."issuedAt" IS DISTINCT FROM OLD."issuedAt" THEN
    RAISE EXCEPTION 'The invoice issue date cannot be replaced';
  END IF;
  IF (OLD."issuedAt" IS NOT NULL OR OLD."billingIdentity" IS NOT NULL) AND NEW."billingIdentity" IS DISTINCT FROM OLD."billingIdentity" THEN
    RAISE EXCEPTION 'The issued invoice identity cannot be replaced';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER immutable_invoice_identity
BEFORE UPDATE OF "billingIdentity", "issuedAt" ON "invoices"
FOR EACH ROW EXECUTE FUNCTION protect_invoice_identity();
