// @ts-check
import * as contracts from '../services/contractService.js';

/** @param {import('express').Request} req @param {import('express').Response} res */
export async function clientQuote(req, res) {
  res.json({ quote: await contracts.quoteClientContracts(req.user.id, req.body) });
}
/** @param {import('express').Request} req @param {import('express').Response} res */
export async function clientCreate(req, res) {
  res.status(201).json(await contracts.createClientContracts(req.user.id, req.body));
}
/** @param {import('express').Request} req @param {import('express').Response} res */
export async function clientList(req, res) {
  res.json({ contracts: await contracts.listClientContracts(req.user.id) });
}
/** @param {import('express').Request} req @param {import('express').Response} res */
export async function adminQuote(req, res) {
  res.json({ quote: await contracts.quoteFamilyContracts(req.params.id, req.body) });
}
/** @param {import('express').Request} req @param {import('express').Response} res */
export async function adminCreate(req, res) {
  res.status(201).json(await contracts.createFamilyContracts(req.params.id, req.body, req.user.id));
}
/** @param {import('express').Request} req @param {import('express').Response} res */
export async function adminList(req, res) {
  res.json({ contracts: await contracts.listFamilyContracts(req.params.id) });
}
