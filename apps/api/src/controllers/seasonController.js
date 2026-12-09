// @ts-check
import * as seasonService from '../services/seasonService.js';

/** @param {import('express').Request} _req @param {import('express').Response} res */
export async function listAdminSeasons(_req, res) {
  res.json({ seasons: await seasonService.listAdminSeasons() });
}
/** @param {import('express').Request} _req @param {import('express').Response} res */
export async function listPublicSeasons(_req, res) {
  res.json({ seasons: await seasonService.listPublicSeasons() });
}
/** @param {import('express').Request} req @param {import('express').Response} res */
export async function createSeason(req, res) {
  res.status(201).json({ season: await seasonService.createSchoolSeason(req.body) });
}
/** @param {import('express').Request} req @param {import('express').Response} res */
export async function updateSeason(req, res) {
  res.json({ season: await seasonService.updateSchoolSeason(req.params.id, req.body) });
}
/** @param {import('express').Request} req @param {import('express').Response} res */
export async function saveOffer(req, res) {
  res.json({ offer: await seasonService.saveSeasonOffer(req.params.id, req.body) });
}
/** @param {import('express').Request} req @param {import('express').Response} res */
export async function publishSeason(req, res) {
  res.json({ season: await seasonService.publishSchoolSeason(req.params.id) });
}

/** @param {import('express').Request} req @param {import('express').Response} res */
export async function unpublishSeason(req, res) {
  res.json({ season: await seasonService.unpublishSchoolSeason(req.params.id) });
}
