// @ts-check
import {
  adminRiderDocumentParamSchema,
  adminUploadLicenseFieldsSchema,
  compatibilityAuditSchema,
  checkoutAttemptListQuerySchema,
  checkoutAttemptParamSchema,
  checkoutAttemptRecoverySchema,
  createDiscountRuleSchema,
  createInvoiceSchema,
  createRiderContractsSchema,
  riderContractQuoteSchema,
  createMemberSchema,
  createSubscriptionPlanSchema,
  familyIdParamSchema,
  financialMovementExportQuerySchema,
  invoiceExportQuerySchema,
  invoiceHistoryQuerySchema,
  invoiceIdParamSchema,
  reviewDocumentSchema,
  riderDocumentReviewParamSchema,
  ROLES,
  schoolSeasonBodySchema,
  seasonIdParamSchema,
  seasonOfferBodySchema,
  publishSchoolSeasonSchema,
  updateDiscountRuleSchema,
  updateMemberProfileSchema,
  updateSubscriptionPlanSchema,
  userIdParamSchema,
  planningAttentionQuerySchema,
} from '@equime/shared';
import { Router } from 'express';

import * as adminController from '../controllers/adminController.js';
import * as billingController from '../controllers/billingController.js';
import * as contractController from '../controllers/contractController.js';
import * as paymentController from '../controllers/paymentController.js';
import * as seasonController from '../controllers/seasonController.js';
import { riderDocumentUpload } from '../lib/uploads.js';
import { requireAuth, requireRole } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';

const router = Router();

router.use(requireAuth, requireRole(ROLES.ADMIN));

router.get(
  '/checkout-attempts',
  validate(checkoutAttemptListQuerySchema, 'query'),
  paymentController.listCheckoutAttempts
);
router.get(
  '/checkout-recoveries',
  validate(checkoutAttemptListQuerySchema, 'query'),
  paymentController.listCheckoutRecoveries
);
router.post(
  '/checkout-attempts/:attemptId/recover',
  validate(checkoutAttemptParamSchema, 'params'),
  validate(checkoutAttemptRecoverySchema),
  paymentController.recoverCheckoutAttempt
);
router.get(
  '/families/:id/contracts',
  validate(familyIdParamSchema, 'params'),
  contractController.adminList
);
router.post(
  '/families/:id/contracts/quote',
  validate(familyIdParamSchema, 'params'),
  validate(riderContractQuoteSchema),
  contractController.adminQuote
);
router.post(
  '/families/:id/contracts',
  validate(familyIdParamSchema, 'params'),
  validate(createRiderContractsSchema),
  contractController.adminCreate
);

router
  .route('/school-seasons')
  .get(seasonController.listAdminSeasons)
  .post(validate(schoolSeasonBodySchema), seasonController.createSeason);
router.put(
  '/school-seasons/:id',
  validate(seasonIdParamSchema, 'params'),
  validate(schoolSeasonBodySchema),
  seasonController.updateSeason
);
router.post(
  '/school-seasons/:id/offers',
  validate(seasonIdParamSchema, 'params'),
  validate(seasonOfferBodySchema),
  seasonController.saveOffer
);
router.post(
  '/school-seasons/:id/publish',
  validate(seasonIdParamSchema, 'params'),
  validate(publishSchoolSeasonSchema),
  seasonController.publishSeason
);
router.post(
  '/school-seasons/:id/unpublish',
  validate(seasonIdParamSchema, 'params'),
  seasonController.unpublishSeason
);

router.get('/dashboard-kpis', adminController.dashboardKpis);
router.get(
  '/planning-attention',
  validate(planningAttentionQuerySchema, 'query'),
  adminController.planningAttention
);
router.get('/members', adminController.listMembers);
router.post('/members', validate(createMemberSchema), adminController.createMember);
router.patch(
  '/members/:id',
  validate(userIdParamSchema, 'params'),
  validate(updateMemberProfileSchema),
  adminController.updateMember
);
router.get('/instructors', adminController.listInstructors);
router.get('/audit-logs', adminController.listAuditLogs);
router.post('/members/:id/ban', validate(userIdParamSchema, 'params'), adminController.banMember);
router.post(
  '/members/:id/unban',
  validate(userIdParamSchema, 'params'),
  adminController.unbanMember
);
router.get('/pending-documents', adminController.listPendingDocuments);
router.post(
  '/riders/:riderId/review-document',
  validate(riderDocumentReviewParamSchema, 'params'),
  validate(reviewDocumentSchema),
  adminController.reviewDocument
);
router.get(
  '/riders/:riderId/documents/:docType',
  validate(adminRiderDocumentParamSchema, 'params'),
  adminController.downloadRiderDocument
);
router.get('/riders/missing-license', adminController.listRidersMissingLicense);
router.post(
  '/riders/:riderId/license',
  validate(riderDocumentReviewParamSchema, 'params'),
  riderDocumentUpload.single('file'),
  validate(adminUploadLicenseFieldsSchema),
  adminController.uploadLicense
);

router.patch(
  '/families/:id/subscription',
  validate(familyIdParamSchema, 'params'),
  billingController.adminChangeFamilySubscription
);

router.post('/compatibility-audit', validate(compatibilityAuditSchema), billingController.runAudit);

router
  .route('/subscription-plans')
  .get(billingController.listSubscriptionPlans)
  .post(validate(createSubscriptionPlanSchema), billingController.createSubscriptionPlan);

router
  .route('/subscription-plans/:id')
  .patch(
    validate(invoiceIdParamSchema, 'params'),
    validate(updateSubscriptionPlanSchema),
    billingController.updateSubscriptionPlan
  )
  .delete(validate(invoiceIdParamSchema, 'params'), billingController.deleteSubscriptionPlan);

router
  .route('/discount-rules')
  .get(billingController.listDiscountRules)
  .post(validate(createDiscountRuleSchema), billingController.createDiscountRule);

router
  .route('/discount-rules/:id')
  .patch(
    validate(invoiceIdParamSchema, 'params'),
    validate(updateDiscountRuleSchema),
    billingController.updateDiscountRule
  )
  .delete(validate(invoiceIdParamSchema, 'params'), billingController.deleteDiscountRule);

router
  .route('/invoices')
  .get(billingController.listAdminInvoices)
  .post(validate(createInvoiceSchema), billingController.createInvoice);

router.post('/invoices/generate-subscriptions', billingController.generateSubscriptionInvoices);
router.get(
  '/financial-movements/export',
  validate(financialMovementExportQuerySchema, 'query'),
  billingController.exportFinancialMovementsCsv
);
// Déclarée avant `/invoices/:id`, sinon « export » serait lu comme un identifiant.
router.get(
  '/invoices/export',
  validate(invoiceExportQuerySchema, 'query'),
  billingController.exportInvoicesCsv
);
router.get(
  '/invoices/:id/pdf',
  validate(invoiceIdParamSchema, 'params'),
  billingController.downloadAdminInvoicePdf
);
router.get(
  '/invoices/:id/history',
  validate(invoiceIdParamSchema, 'params'),
  validate(invoiceHistoryQuerySchema, 'query'),
  billingController.getAdminInvoiceHistory
);
router.get(
  '/invoices/:id',
  validate(invoiceIdParamSchema, 'params'),
  billingController.getAdminInvoice
);
router.post(
  '/invoices/:id/send',
  validate(invoiceIdParamSchema, 'params'),
  billingController.sendInvoice
);
router.post(
  '/invoices/:id/remind',
  validate(invoiceIdParamSchema, 'params'),
  billingController.remindInvoice
);

export default router;
