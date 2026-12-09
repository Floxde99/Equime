// @ts-check
import {
  invoiceIdParamSchema,
  invoiceInstallmentParamSchema,
  ROLES,
  createRiderContractsSchema,
  riderContractQuoteSchema,
} from '@equime/shared';
import { Router } from 'express';

import * as billingController from '../controllers/billingController.js';
import * as contractController from '../controllers/contractController.js';
import * as paymentController from '../controllers/paymentController.js';
import { requireAuth, requireRole } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';

const router = Router();

router.use(requireAuth, requireRole(ROLES.CLIENT));
router.get('/family/contracts', contractController.clientList);
router.post(
  '/family/contracts/quote',
  validate(riderContractQuoteSchema),
  contractController.clientQuote
);
router.post(
  '/family/contracts',
  validate(createRiderContractsSchema),
  contractController.clientCreate
);

router.get('/family/subscription', billingController.getFamilySubscription);
router.post('/family/subscription', billingController.subscribeFamilyPlan);

router.get('/invoices', billingController.listClientInvoices);
router.post(
  '/invoices/:id/installments/:installmentId/checkout',
  validate(invoiceInstallmentParamSchema, 'params'),
  paymentController.createInstallmentCheckout
);
router.post(
  '/invoices/:id/installments/:installmentId/confirm-checkout',
  validate(invoiceInstallmentParamSchema, 'params'),
  paymentController.confirmInstallmentCheckout
);
router.post(
  '/invoices/:id/installments/:installmentId/pay',
  validate(invoiceInstallmentParamSchema, 'params'),
  paymentController.payClientInstallment
);
router.get(
  '/invoices/:id/pdf',
  validate(invoiceIdParamSchema, 'params'),
  billingController.downloadClientInvoicePdf
);
router.post(
  '/invoices/:id/checkout',
  validate(invoiceIdParamSchema, 'params'),
  paymentController.createInvoiceCheckout
);
router.post(
  '/invoices/:id/confirm-checkout',
  validate(invoiceIdParamSchema, 'params'),
  paymentController.confirmInvoiceCheckout
);
router.post(
  '/invoices/:id/pay',
  validate(invoiceIdParamSchema, 'params'),
  billingController.payClientInvoice
);

export default router;
